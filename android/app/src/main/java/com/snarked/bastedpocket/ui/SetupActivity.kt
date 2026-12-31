package com.snarked.bastedpocket.ui

import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import com.snarked.bastedpocket.data.Settings
import com.snarked.bastedpocket.ui.theme.BastedPocketTheme
import java.io.File

/** What opens from the home screen: how to use the app, its key, and setting up another phone. */
class SetupActivity : ComponentActivity() {
    private lateinit var settings: Settings
    private var ready by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        settings = Settings(this)
        val taken = settings.takeFromOldApp()
        ready = settings.key.isNotEmpty()
        setContent {
            BastedPocketTheme {
                Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    Column(
                        modifier = Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Text("Basted Pocket", style = MaterialTheme.typography.headlineSmall)
                        if (ready) Ready(taken) else NotReady()
                    }
                }
            }
        }
    }

    @Composable
    private fun NotReady() {
        Text("This phone needs a GitHub key before it can save recipes to ${settings.repo}.")
        Button(onClick = ::scan) { Text("Scan the code on your other phone") }
        Text("On the other phone, open Basted Pocket and tap \"Show the setup code\".", color = MaterialTheme.colorScheme.onSurfaceVariant)
        KeyField { settings.key = it; ready = settings.key.isNotEmpty() }
    }

    @Composable
    private fun Ready(taken: Boolean) {
        var code by remember { mutableStateOf<Bitmap?>(null) }
        if (taken) Text("The key was taken from the old Basted Pocket app. You can uninstall that one now.")
        Text("To save a recipe, open its page in your browser, tap Share and pick Basted Pocket. It is saved to ${settings.repo}.")
        Text("Set up another phone", style = MaterialTheme.typography.titleMedium)
        Text("Send it the app and install it there. Then open the app on it and scan the setup code from this screen.")
        OutlinedButton(onClick = ::sendApp) { Text("Send the app") }
        OutlinedButton(onClick = { code = if (code == null) draw(settings.code()) else null }) { Text(if (code == null) "Show the setup code" else "Hide the setup code") }
        code?.let {
            Image(it.asImageBitmap(), contentDescription = "Setup code", modifier = Modifier.fillMaxWidth().widthIn(max = 360.dp).aspectRatio(1f), filterQuality = FilterQuality.None)
            Text("Anyone who scans this code can change ${settings.repo}.")
        }
        TextButton(onClick = { settings.key = ""; code = null; ready = false }) { Text("Remove the key from this phone") }
    }

    private fun scan() {
        val only = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        GmsBarcodeScanning.getClient(this, only).startScan()
            .addOnSuccessListener { if (settings.use(it.rawValue.orEmpty())) ready = true else say("That is not a Basted Pocket setup code.") }
            .addOnFailureListener { say("The scanner could not start. Paste the key instead.") }
    }

    /** The app's own file. It holds no key. */
    private fun sendApp() {
        val copy = File(cacheDir, "app/basted-pocket.apk")
        copy.parentFile!!.mkdirs()
        File(applicationInfo.sourceDir).copyTo(copy, overwrite = true)
        val send = Intent(Intent.ACTION_SEND).setType("application/vnd.android.package-archive")
            .putExtra(Intent.EXTRA_STREAM, FileProvider.getUriForFile(this, "$packageName.files", copy))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        startActivity(Intent.createChooser(send, "Send Basted Pocket"))
    }

    private fun draw(text: String): Bitmap {
        val dots = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0)
        return Bitmap.createBitmap(dots.width, dots.height, Bitmap.Config.ARGB_8888).apply {
            for (x in 0 until dots.width) for (y in 0 until dots.height) setPixel(x, y, if (dots[x, y]) 0xFF000000.toInt() else 0xFFFFFFFF.toInt())
        }
    }

    private fun say(text: String) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()
}
