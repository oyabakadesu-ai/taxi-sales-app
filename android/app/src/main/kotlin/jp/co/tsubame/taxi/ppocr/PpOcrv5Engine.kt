package jp.co.tsubame.taxi.ppocr

import android.content.Context
import android.graphics.Bitmap
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession

data class PpOcrv5Word(
    val text: String,
    val confidence: Float,
    val x0: Float,
    val y0: Float,
    val x1: Float,
    val y1: Float
)

data class PpOcrv5Result(
    val modelVersion: String,
    val imageWidth: Int,
    val imageHeight: Int,
    val text: String,
    val words: List<PpOcrv5Word>
)

class PpOcrv5Engine(context: Context) : AutoCloseable {
    private val modelManager = PpOcrv5ModelManager(context.applicationContext)
    private val environment = OrtEnvironment.getEnvironment()
    private var detectionSession: OrtSession? = null
    private var recognitionSession: OrtSession? = null
    private var modelVersion: String = ""
    private var characterDictionary: List<String> = emptyList()

    @Synchronized
    fun isReady(): Boolean = detectionSession != null && recognitionSession != null && characterDictionary.isNotEmpty()

    @Synchronized
    fun prepare(): String {
        if (isReady()) return modelVersion
        val files = modelManager.ensureModels()
        val options = OrtSession.SessionOptions()
        try {
            options.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.BASIC_OPT)
            options.setIntraOpNumThreads(2)
            val newDetection = environment.createSession(files.detectionModel.absolutePath, options)
            val newRecognition = try {
                environment.createSession(files.recognitionModel.absolutePath, options)
            } catch (error: Exception) {
                newDetection.close()
                throw error
            }
            detectionSession?.close()
            recognitionSession?.close()
            detectionSession = newDetection
            recognitionSession = newRecognition
            val characters = files.dictionaryFile.readLines().toMutableList()
            characters.add(" ")
            characterDictionary = listOf("blank") + characters
            modelVersion = files.version
            return modelVersion
        } finally {
            options.close()
        }
    }

    @Synchronized
    fun recognize(bitmap: Bitmap): PpOcrv5Result {
        check(isReady()) { "PP-OCRv5モデルが準備されていません。" }
        require(!bitmap.isRecycled && bitmap.width > 0 && bitmap.height > 0) { "画像を読み取れません。" }
        val detector = TextDetector(detectionSession!!, environment)
        val recognizer = TextRecognizer(recognitionSession!!, environment, characterDictionary)
        val boxes = detector.detect(bitmap)
        val crops = ArrayList<Bitmap>(boxes.size)
        try {
            boxes.forEach { box ->
                crops.add(ImageUtils.cropTextRegion(bitmap, ImageUtils.orderPointsClockwise(box.points)))
            }
            val recognized = recognizer.recognize(crops)
            val words = boxes.zip(recognized).mapNotNull { (box, result) ->
                val value = result.text.trim()
                if (value.isEmpty()) return@mapNotNull null
                val rect = box.boundingRect()
                PpOcrv5Word(
                    value,
                    result.confidence.coerceIn(0f, 1f),
                    rect.left.coerceIn(0f, bitmap.width.toFloat()),
                    rect.top.coerceIn(0f, bitmap.height.toFloat()),
                    rect.right.coerceIn(0f, bitmap.width.toFloat()),
                    rect.bottom.coerceIn(0f, bitmap.height.toFloat())
                )
            }
            return PpOcrv5Result(
                modelVersion,
                bitmap.width,
                bitmap.height,
                words.joinToString("\n") { it.text },
                words
            )
        } finally {
            crops.forEach { if (!it.isRecycled) it.recycle() }
        }
    }

    @Synchronized
    override fun close() {
        detectionSession?.close()
        recognitionSession?.close()
        detectionSession = null
        recognitionSession = null
        characterDictionary = emptyList()
        modelVersion = ""
    }
}
