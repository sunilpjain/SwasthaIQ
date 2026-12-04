package expo.modules.pcmrecorder

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * DIG-56: captures the microphone as 16-bit mono PCM and sends it to JavaScript in fixed chunks
 * (base64) with a 0–1 level for the waveform. Nothing is written to storage.
 *
 * Stops by itself and sends onInterrupted when another app takes audio focus (an incoming call,
 * for example) or Android silences the microphone, so the app can show "Paused" and resume later.
 * Screen lock and app switching are handled in JavaScript (the app pauses when it leaves the
 * foreground).
 */
class PcmRecorderModule : Module() {
  private var recorder: AudioRecord? = null
  private var thread: Thread? = null
  @Volatile private var running = false
  private var focusRequest: AudioFocusRequest? = null
  private var recordingCallback: AudioManager.AudioRecordingCallback? = null
  private val mainHandler = Handler(Looper.getMainLooper())

  private val context: Context
    get() = appContext.reactContext ?: throw CodedException("ERR_NO_CONTEXT", "No app context", null)

  private val audioManager: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  override fun definition() = ModuleDefinition {
    Name("PcmRecorder")

    Events("onChunk", "onInterrupted")

    AsyncFunction("start") { sampleRate: Int, chunkMs: Int ->
      start(sampleRate, chunkMs)
    }

    AsyncFunction("stop") {
      stop()
    }

    Function("isRecording") {
      running
    }

    OnDestroy {
      stop()
    }
  }

  @Synchronized
  private fun start(sampleRate: Int, chunkMs: Int) {
    if (running) return
    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      throw CodedException("ERR_MIC_PERMISSION", "Microphone permission not granted", null)
    }
    val chunkBytes = sampleRate * 2 * chunkMs / 1000
    val minBuffer = AudioRecord.getMinBufferSize(
      sampleRate,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT
    )
    if (minBuffer <= 0 || chunkBytes <= 0) {
      throw CodedException("ERR_MIC_FORMAT", "Recording format not supported", null)
    }
    val rec = AudioRecord(
      MediaRecorder.AudioSource.VOICE_RECOGNITION,
      sampleRate,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
      max(minBuffer, chunkBytes * 4)
    )
    if (rec.state != AudioRecord.STATE_INITIALIZED) {
      rec.release()
      throw CodedException("ERR_MIC_BUSY", "Microphone is not available", null)
    }
    requestFocus()
    watchSilencing(rec)
    rec.startRecording()
    recorder = rec
    running = true
    thread = Thread({ readLoop(rec, chunkBytes) }, "pcm-recorder").also { it.start() }
  }

  private fun readLoop(rec: AudioRecord, chunkBytes: Int) {
    val buf = ByteArray(chunkBytes)
    while (running) {
      var off = 0
      while (off < chunkBytes && running) {
        val n = rec.read(buf, off, chunkBytes - off)
        if (n < 0) {
          mainHandler.post { interrupt("error") }
          return
        }
        off += n
      }
      if (off == chunkBytes && running) {
        sendEvent(
          "onChunk",
          mapOf(
            "data" to Base64.encodeToString(buf, 0, off, Base64.NO_WRAP),
            "level" to level(buf, off)
          )
        )
      }
    }
  }

  /** Root mean square of the samples, scaled so normal speech fills most of 0–1. */
  private fun level(buf: ByteArray, len: Int): Double {
    var sum = 0.0
    val samples = len / 2
    for (i in 0 until samples) {
      val s = ((buf[2 * i + 1].toInt() shl 8) or (buf[2 * i].toInt() and 0xff)).toShort().toDouble()
      sum += s * s
    }
    val rms = sqrt(sum / max(1, samples)) / 32768.0
    return min(1.0, rms * 4)
  }

  private fun requestFocus() {
    val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
      .setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ASSISTANT)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build()
      )
      .setOnAudioFocusChangeListener({ change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
          interrupt("focus_loss")
        }
      }, mainHandler)
      .build()
    audioManager.requestAudioFocus(req)
    focusRequest = req
  }

  /** Android silences an app's microphone when a call or another recorder takes it. */
  private fun watchSilencing(rec: AudioRecord) {
    val cb = object : AudioManager.AudioRecordingCallback() {
      override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) {
        val mine = configs.firstOrNull { it.clientAudioSessionId == rec.audioSessionId }
        if (mine != null && mine.isClientSilenced) interrupt("silenced")
      }
    }
    audioManager.registerAudioRecordingCallback(cb, mainHandler)
    recordingCallback = cb
  }

  private fun interrupt(reason: String) {
    if (!running) return
    stop()
    sendEvent("onInterrupted", mapOf("reason" to reason))
  }

  @Synchronized
  private fun stop() {
    running = false
    thread?.let { if (it != Thread.currentThread()) it.join(500) }
    thread = null
    recorder?.let {
      try {
        it.stop()
      } catch (_: IllegalStateException) {
      }
      it.release()
    }
    recorder = null
    recordingCallback?.let { audioManager.unregisterAudioRecordingCallback(it) }
    recordingCallback = null
    focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    focusRequest = null
  }
}
