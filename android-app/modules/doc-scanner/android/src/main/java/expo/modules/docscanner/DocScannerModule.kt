package expo.modules.docscanner

import android.app.Activity
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * DIG-62: Google's ML Kit document scanner. It runs in Google Play services (its own camera
 * screen, so the app needs no camera permission): edge detection, crop, clean-up and several
 * pages. Resolves with the pages' JPEG file URIs in the app's cache, or null when the doctor
 * cancels. Replaces react-native-document-scanner-plugin, which found no current activity on
 * the new architecture and threw a NullPointerException.
 */
class DocScannerModule : Module() {
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("DocScanner")

    AsyncFunction("scan") { pageLimit: Int, promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject(CodedException("ERR_NO_ACTIVITY", "The app is not on screen", null))
        return@AsyncFunction
      }
      if (pending != null) {
        promise.reject(CodedException("ERR_BUSY", "The scanner is already open", null))
        return@AsyncFunction
      }
      val options = GmsDocumentScannerOptions.Builder()
        .setGalleryImportAllowed(false)
        .setPageLimit(pageLimit.coerceIn(1, 100))
        .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
        .build()
      pending = promise
      // Anything thrown before the scanner's screen opens must clear `pending`, or every later
      // tap says "already open" until the app is closed.
      val start = try {
        GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
      } catch (e: Exception) {
        fail(CodedException("ERR_START", describe(e), e))
        return@AsyncFunction
      }
      start
        .addOnSuccessListener { sender ->
          try {
            activity.startIntentSenderForResult(sender, REQUEST_CODE, null, 0, 0, 0)
          } catch (e: Exception) {
            fail(CodedException("ERR_START", describe(e), e))
          }
        }
        .addOnFailureListener { e ->
          val code = if (e is MlKitException && e.errorCode == MlKitException.UNAVAILABLE) {
            "ERR_DOWNLOADING"
          } else {
            "ERR_START"
          }
          fail(CodedException(code, describe(e), e))
        }
    }.runOnQueue(Queues.MAIN) // ML Kit's scanner client and startIntentSenderForResult want the UI thread.

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      if (payload.resultCode != Activity.RESULT_OK) {
        promise.resolve(null)
        return@OnActivityResult
      }
      val result = GmsDocumentScanningResult.fromActivityResultIntent(payload.data)
      val pages = result?.pages?.map { it.imageUri.toString() } ?: emptyList()
      promise.resolve(if (pages.isEmpty()) null else pages)
    }
  }

  /**
   * The error with where it happened (class.method:line of the first frames), so a failure on a
   * doctor's phone can be traced without logs. Holds no patient data.
   */
  private fun describe(e: Throwable): String {
    val frames = e.stackTrace.take(4).joinToString(" < ") { "${it.className.substringAfterLast('.')}.${it.methodName}:${it.lineNumber}" }
    return "${e.javaClass.simpleName}: ${e.message ?: "no message"} at $frames"
  }

  private fun fail(e: CodedException) {
    val promise = pending ?: return
    pending = null
    promise.reject(e)
  }

  companion object {
    private const val REQUEST_CODE = 6262
  }
}
