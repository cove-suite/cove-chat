package com.cove.chat.speech

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.coroutines.coroutineContext
import kotlinx.coroutines.ensureActive

enum class SpeechProblem { Offline, Stopped, Space, Failed, /** A language not downloaded, when Cove reads by itself. */ Other }

class SpeechError(val problem: SpeechProblem, cause: Throwable? = null) : Exception(problem.name, cause)

/** The answer to one request: [status] and, for 200 and 206, the bytes. */
class Fetched(val status: Int, val body: InputStream, val close: () -> Unit)

/**
 * A plain request to GitHub for [file] from byte [from]. Its own connection: no Cove token, server address or cookie
 * is ever part of it.
 */
fun fetchFromGitHub(file: ModelFile, from: Long): Fetched {
    val c = URL(SpeechManifest.MODELS_URL + file.file).openConnection() as HttpURLConnection
    c.connectTimeout = 15_000
    c.readTimeout = 30_000
    c.useCaches = false
    c.setRequestProperty("User-Agent", "Cove")
    // The files are gzip already; the size and hash are of the bytes as they are.
    c.setRequestProperty("Accept-Encoding", "identity")
    if (from > 0) c.setRequestProperty("Range", "bytes=$from-")
    val status = c.responseCode
    val body = if (status == 200 || status == 206) c.inputStream else ByteArray(0).inputStream()
    return Fetched(status, body) { c.disconnect() }
}

/**
 * Downloaded model files in [root] (app-private, one folder per pinned commit). They are public data, not the user's,
 * so signing out keeps them.
 */
class ModelStore(
    private val root: File,
    private val fetch: (ModelFile, Long) -> Fetched = ::fetchFromGitHub,
    private val freeBytes: (File) -> Long = { it.usableSpace }
) {
    private val dir get() = File(root, SpeechManifest.COMMIT.take(12))

    fun file(f: ModelFile): File = File(dir, f.file)
    private fun part(f: ModelFile) = File(dir, f.file + ".part")

    fun has(f: ModelFile): Boolean = file(f).length() == f.size

    fun storedModels(): Set<String> = SpeechManifest.MODELS.filter { has(it.data) }.map { it.id }.toSet()

    /** Bytes of the models and helpers kept. */
    fun usedBytes(): Long = root.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    fun remove(f: ModelFile) {
        file(f).delete()
        part(f).delete()
    }

    fun dropPart(f: ModelFile) {
        part(f).delete()
    }

    fun removeAll() {
        root.deleteRecursively()
    }

    /**
     * Downloads one file and keeps it only when size and SHA-256 match the manifest. A broken download goes on from
     * where it stopped. Blocking.
     *
     * @throws SpeechError `Offline` without a connection, `Stopped` when it breaks off, `Space` when the device is
     *   full, `Failed` for a wrong or unreachable file.
     */
    suspend fun download(f: ModelFile, onProgress: (Long) -> Unit = {}) {
        // Files of an earlier commit are never used again.
        root.listFiles()?.filter { it.name != dir.name }?.forEach { it.deleteRecursively() }
        dir.mkdirs()
        val part = part(f)
        if (part.length() > f.size) part.delete()
        var have = part.length()
        var received = 0L
        try {
            if (have < f.size) {
                if (freeBytes(dir) < f.size - have + SPARE) throw SpeechError(SpeechProblem.Space)
                val res = fetch(f, have)
                try {
                    if (res.status != 200 && res.status != 206) {
                        part.delete()
                        throw SpeechError(SpeechProblem.Failed)
                    }
                    if (res.status == 200) have = 0
                    RandomAccessFile(part, "rw").use { out ->
                        out.setLength(have)
                        out.seek(have)
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            coroutineContext.ensureActive()
                            val n = res.body.read(buffer)
                            if (n < 0) break
                            if (have + n > f.size) {
                                part.delete()
                                throw SpeechError(SpeechProblem.Failed)
                            }
                            out.write(buffer, 0, n)
                            have += n
                            received += n
                            onProgress(have)
                        }
                    }
                } finally {
                    res.close()
                }
            }
        } catch (e: IOException) {
            val problem = when {
                freeBytes(dir) < SPARE -> SpeechProblem.Space
                received > 0 -> SpeechProblem.Stopped
                else -> SpeechProblem.Offline
            }
            throw SpeechError(problem, e)
        }
        if (have != f.size) throw SpeechError(SpeechProblem.Stopped)
        coroutineContext.ensureActive()
        if (sha256(part) != f.sha256) {
            part.delete()
            throw SpeechError(SpeechProblem.Failed)
        }
        file(f).delete()
        if (!part.renameTo(file(f))) throw SpeechError(SpeechProblem.Failed)
        onProgress(f.size)
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                digest.update(buffer, 0, n)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }

    private companion object {
        /** Room left over after a download. */
        const val SPARE = 10L * 1024 * 1024
    }
}
