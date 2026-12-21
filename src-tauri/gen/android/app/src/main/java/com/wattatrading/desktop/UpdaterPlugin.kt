package com.wattatrading.desktop

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File

@InvokeArg
class InstallApkArgs {
  lateinit var path: String
}

/**
 * Abre el instalador del sistema con un APK ya descargado en la caché de la app.
 * La descarga y la verificación SHA-256 las hace Rust (src-tauri/src/updates.rs).
 */
@TauriPlugin
class UpdaterPlugin(private val activity: Activity) : Plugin(activity) {

  @Command
  fun installApk(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(InstallApkArgs::class.java)
      val file = File(args.path)
      if (!file.exists()) {
        invoke.reject("No se encontró el archivo de actualización descargado.")
        return
      }

      // Android 8+: hace falta permitir «Instalar apps desconocidas» para esta app.
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        !activity.packageManager.canRequestPackageInstalls()
      ) {
        val settings = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${activity.packageName}")
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(settings)
        val ret = JSObject()
        ret.put("status", "permission_required")
        invoke.resolve(ret)
        return
      }

      val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
      val intent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      activity.startActivity(intent)
      val ret = JSObject()
      ret.put("status", "started")
      invoke.resolve(ret)
    } catch (e: Exception) {
      invoke.reject(e.message ?: "No se pudo abrir el instalador de Android.")
    }
  }
}
