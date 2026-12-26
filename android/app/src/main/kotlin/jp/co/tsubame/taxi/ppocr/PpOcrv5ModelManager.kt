package jp.co.tsubame.taxi.ppocr

import android.content.Context
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

private data class PpOcrv5Asset(
    val fileName: String,
    val sha256: String,
    val sizeBytes: Long
)

data class PpOcrv5ModelFiles(
    val version: String,
    val detectionModel: File,
    val recognitionModel: File,
    val dictionaryFile: File
)

class PpOcrv5ModelManager(context: Context) {
    companion object {
        const val MODEL_VERSION = "pp-ocrv5-202410"
        private const val BASE_URL = "https://models.ente.io/PP-OCRv5/"
        private const val CONNECT_TIMEOUT_MS = 15_000
        private const val READ_TIMEOUT_MS = 180_000
        private const val BUFFER_SIZE = 8 * 1024
        private val ASSETS = listOf(
            PpOcrv5Asset("det.onnx", "d7fe3ea74652890722c0f4d02458b7261d9f5ae6c92904d05707c9eb155c7924", 4_748_769),
            PpOcrv5Asset("rec.onnx", "bf66820f48fa99f779974c4df78e5274a9d8e0458c4137e8c5357e40e2c3faf2", 16_517_247),
            PpOcrv5Asset("ppocrv5_dict.txt", "d1979e9f794c464c0d2e0b70a7fe14dd978e9dc644c0e71f14158cdf8342af1b", 74_012)
        )
    }

    private val cacheDirectory = File(context.filesDir, "ppocrv5/$MODEL_VERSION")

    @Synchronized
    fun isReady(): Boolean = ASSETS.all { asset ->
        val file = File(cacheDirectory, asset.fileName)
        file.exists() && file.length() == asset.sizeBytes && verifySha256(file, asset.sha256)
    }

    @Synchronized
    fun ensureModels(): PpOcrv5ModelFiles {
        if (!cacheDirectory.exists() && !cacheDirectory.mkdirs()) {
            throw IOException("PP-OCRv5 model cache directory could not be created")
        }
        val files = ASSETS.associateWith { asset ->
            val target = File(cacheDirectory, asset.fileName)
            if (target.exists() && target.length() == asset.sizeBytes && verifySha256(target, asset.sha256)) {
                target
            } else {
                downloadAsset(asset, target)
            }
        }
        return PpOcrv5ModelFiles(
            MODEL_VERSION,
            files.getValue(ASSETS[0]),
            files.getValue(ASSETS[1]),
            files.getValue(ASSETS[2])
        )
    }

    private fun downloadAsset(asset: PpOcrv5Asset, target: File): File {
        val temp = File.createTempFile("ppocrv5-", ".download", cacheDirectory)
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(BASE_URL + asset.fileName).openConnection() as HttpURLConnection).apply {
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                requestMethod = "GET"
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "TsubameTaxi-LocalOCR/1.0")
            }
            val code = connection.responseCode
            if (code != HttpURLConnection.HTTP_OK) {
                throw IOException("PP-OCRv5 model download failed (" + asset.fileName + ": HTTP " + code + ")")
            }
            connection.inputStream.use { input ->
                FileOutputStream(temp).use { output ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        if (count == 0) continue
                        output.write(buffer, 0, count)
                    }
                    output.fd.sync()
                }
            }
            if (temp.length() != asset.sizeBytes) {
                throw IOException("PP-OCRv5 model size mismatch: " + asset.fileName)
            }
            val actual = sha256(temp)
            if (!actual.equals(asset.sha256, ignoreCase = true)) {
                throw IOException("PP-OCRv5 model checksum mismatch: " + asset.fileName)
            }
            if (target.exists() && !target.delete()) {
                throw IOException("Old PP-OCRv5 model could not be replaced: " + asset.fileName)
            }
            if (!temp.renameTo(target)) {
                throw IOException("PP-OCRv5 model could not be installed: " + asset.fileName)
            }
            return target
        } finally {
            connection?.disconnect()
            if (temp.exists()) temp.delete()
        }
    }

    private fun verifySha256(file: File, expected: String): Boolean = try {
        sha256(file).equals(expected, ignoreCase = true)
    } catch (_: Exception) {
        false
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                if (count > 0) digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}
