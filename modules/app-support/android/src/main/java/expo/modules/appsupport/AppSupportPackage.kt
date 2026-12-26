package expo.modules.appsupport

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler
import expo.modules.core.interfaces.ReactActivityLifecycleListener

object VolumeKeys {
  @Volatile var listener: ((up: Boolean) -> Unit)? = null
  @Volatile var paused = false

  /** True when the key is used up, so that Android does not change the volume. */
  fun handle(keyCode: Int, event: KeyEvent?, down: Boolean): Boolean {
    val current = listener ?: return false
    if (paused || (keyCode != KeyEvent.KEYCODE_VOLUME_UP && keyCode != KeyEvent.KEYCODE_VOLUME_DOWN)) return false
    // One page for each press, however long it is held.
    if (down && event?.repeatCount == 0) current(keyCode == KeyEvent.KEYCODE_VOLUME_UP)
    return true
  }
}

/**
 * When the phone has closed the app, Android starts it again with what started it before. A file that
 * was opened then must not be opened again: its access is gone, and the user only tapped the icon.
 */
class OpenedFiles : ReactActivityLifecycleListener {
  private fun store(activity: Activity) = activity.getSharedPreferences("opened-files", Context.MODE_PRIVATE)

  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    val file = activity.intent?.takeIf { it.action == Intent.ACTION_VIEW }?.dataString ?: return
    // Another file, or the same one opened anew, comes with another task.
    val opened = "${activity.taskId} $file".hashCode()
    if (store(activity).getInt(KEY, 0) == opened) activity.intent = Intent(Intent.ACTION_MAIN)
    else store(activity).edit().putInt(KEY, opened).apply()
  }

  override fun onDestroy(activity: Activity) {
    // Closed by the user. Android may use the same task for the next file.
    if (activity.isFinishing) store(activity).edit().remove(KEY).apply()
  }

  private companion object {
    const val KEY = "last"
  }
}

class AppSupportPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(OpenedFiles())

  override fun createReactActivityHandlers(activityContext: Context): List<ReactActivityHandler> =
    listOf(
      object : ReactActivityHandler {
        override fun onKeyDown(keyCode: Int, event: KeyEvent?) = VolumeKeys.handle(keyCode, event, true)
        override fun onKeyUp(keyCode: Int, event: KeyEvent) = VolumeKeys.handle(keyCode, event, false)
      }
    )
}
