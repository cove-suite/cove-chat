package com.cove.chat.speech

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaDataSource
import android.media.MediaExtractor
import android.media.MediaFormat
import java.nio.ByteOrder

/** Longer recordings are refused rather than running the app out of memory. */
private const val MAX_SECONDS = 20 * 60

/**
 * A voice note (AAC in m4a, or Opus in webm/ogg) as the engine takes it: mono float, 16 kHz. Reads from memory, so
 * no decrypted copy is written to disk. Blocking.
 */
fun decodeTo16k(bytes: ByteArray): FloatArray {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
        extractor.setDataSource(object : MediaDataSource() {
            override fun readAt(position: Long, buffer: ByteArray, offset: Int, size: Int): Int {
                if (position >= bytes.size) return -1
                val n = minOf(size.toLong(), bytes.size - position).toInt()
                System.arraycopy(bytes, position.toInt(), buffer, offset, n)
                return n
            }
            override fun getSize(): Long = bytes.size.toLong()
            override fun close() {}
        })
        val track = (0 until extractor.trackCount).firstOrNull {
            extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME).orEmpty().startsWith("audio/")
        } ?: throw SpeechError(SpeechProblem.Failed)
        val format = extractor.getTrackFormat(track)
        extractor.selectTrack(track)
        val decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
        codec = decoder
        decoder.configure(format, null, null, 0)
        decoder.start()

        var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        var rate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        var float = false
        var resampler: Resampler? = null
        var frames = 0L
        var mono = FloatArray(0)
        val info = MediaCodec.BufferInfo()
        var fed = false
        var idle = 0
        while (true) {
            if (!fed) {
                val i = decoder.dequeueInputBuffer(10_000)
                if (i >= 0) {
                    val n = extractor.readSampleData(decoder.getInputBuffer(i)!!, 0)
                    if (n < 0) {
                        decoder.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        fed = true
                    } else {
                        decoder.queueInputBuffer(i, 0, n, extractor.sampleTime, 0)
                        extractor.advance()
                    }
                }
            }
            val o = decoder.dequeueOutputBuffer(info, 10_000)
            if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                // HE-AAC and Opus say their real rate and channels only here.
                val out = decoder.outputFormat
                channels = out.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                rate = out.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                float = out.containsKey(MediaFormat.KEY_PCM_ENCODING) && out.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
            } else if (o >= 0) {
                idle = 0
                val buffer = decoder.getOutputBuffer(o)!!.order(ByteOrder.nativeOrder())
                buffer.position(info.offset)
                buffer.limit(info.offset + info.size)
                val count = info.size / ((if (float) 4 else 2) * channels)
                if (count > 0) {
                    if (mono.size < count) mono = FloatArray(count)
                    val floats = if (float) buffer.asFloatBuffer() else null
                    val shorts = if (float) null else buffer.asShortBuffer()
                    for (f in 0 until count) {
                        var sum = 0f
                        repeat(channels) { sum += floats?.get() ?: (shorts!!.get() / 32768f) }
                        mono[f] = sum / channels
                    }
                    frames += count
                    if (frames > MAX_SECONDS.toLong() * rate) throw SpeechError(SpeechProblem.Failed)
                    (resampler ?: Resampler(rate).also { resampler = it }).feed(mono, count)
                }
                decoder.releaseOutputBuffer(o, false)
                if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
            } else if (fed && ++idle > 500) {
                // A decoder that never says it is done.
                throw SpeechError(SpeechProblem.Failed)
            }
        }
        return resampler?.finish() ?: throw SpeechError(SpeechProblem.Failed)
    } finally {
        runCatching { codec?.release() }
        extractor.release()
    }
}
