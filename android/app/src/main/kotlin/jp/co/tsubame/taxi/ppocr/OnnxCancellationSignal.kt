package jp.co.tsubame.taxi.ppocr

import ai.onnxruntime.OnnxTensorLike
import ai.onnxruntime.OrtSession
import java.util.concurrent.CancellationException

class OnnxCancellationSignal {
    @Volatile private var cancelled = false
    val isCancelled: Boolean get() = cancelled
    fun cancel() { cancelled = true }
    fun ensureActive() {
        if (cancelled) throw CancellationException("PP-OCRv5 request cancelled")
    }
    fun run(session: OrtSession, inputs: Map<String, OnnxTensorLike>): OrtSession.Result {
        ensureActive()
        val result = session.run(inputs)
        if (cancelled) {
            result.close()
            ensureActive()
        }
        return result
    }
}

internal fun runOnnx(
    session: OrtSession,
    inputs: Map<String, OnnxTensorLike>,
    cancellationSignal: OnnxCancellationSignal?
): OrtSession.Result = cancellationSignal?.run(session, inputs) ?: session.run(inputs)
