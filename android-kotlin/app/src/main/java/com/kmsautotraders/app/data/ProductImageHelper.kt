package com.kmsautotraders.app.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.Locale

data class PreparedProductImage(
    val fileName: String,
    val mimeType: String,
    val ext: String,
    val base64: String,
    val previewBitmap: Bitmap,
    val width: Int,
    val height: Int,
    val compressedBytes: Int
)

object ProductImageHelper {
    private const val MAX_DIM_PX = 1080
    private const val TARGET_MAX_BYTES = 1_800_000
    private const val HARD_MAX_BYTES = 5 * 1024 * 1024

    fun sanitizeProductIdBase(productId: String): String {
        val cleaned = productId.trim()
            .replace(Regex("""[^a-zA-Z0-9_-]"""), "_")
            .take(64)
            .trim('_')
        return cleaned.ifBlank { "part_${System.currentTimeMillis()}" }
    }

    fun createCameraTempUri(context: Context): Uri {
        val dir = File(context.cacheDir, "camera_images").apply { mkdirs() }
        val file = File(dir, "capture_${System.currentTimeMillis()}.jpg")
        return FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
    }

    private fun queryDisplayName(context: Context, uri: Uri): String {
        return runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (idx >= 0) cursor.getString(idx) else ""
                    } else {
                        ""
                    }
                } ?: ""
        }.getOrDefault("")
    }

    private fun resolveAllowedMimeAndExt(context: Context, uri: Uri): Pair<String, String> {
        val rawMime = context.contentResolver.getType(uri)?.lowercase(Locale.US)?.trim().orEmpty()
        val displayName = queryDisplayName(context, uri).ifBlank { uri.lastPathSegment.orEmpty() }
            .lowercase(Locale.US)

        return when {
            rawMime == "image/jpeg" || rawMime == "image/jpg" -> "image/jpeg" to "jpg"
            rawMime == "image/png" -> "image/png" to "png"
            rawMime == "image/webp" -> "image/webp" to "webp"
            rawMime.isNotBlank() && rawMime != "application/octet-stream" ->
                throw IllegalArgumentException("Unsupported image format ($rawMime). Only JPG, JPEG, PNG, and WEBP are allowed.")
            displayName.endsWith(".png") -> "image/png" to "png"
            displayName.endsWith(".webp") -> "image/webp" to "webp"
            displayName.endsWith(".jpeg") || displayName.endsWith(".jpg") -> "image/jpeg" to "jpg"
            rawMime.isBlank() && uri.toString().contains("camera_images", ignoreCase = true) ->
                "image/jpeg" to "jpg"
            else ->
                throw IllegalArgumentException("Unsupported file type. Please choose a JPG, JPEG, PNG, or WEBP image.")
        }
    }

    private fun calculateInSampleSize(width: Int, height: Int, reqDim: Int): Int {
        var inSampleSize = 1
        if (height > reqDim || width > reqDim) {
            var halfH = height / 2
            var halfW = width / 2
            while ((halfH / inSampleSize) >= reqDim && (halfW / inSampleSize) >= reqDim) {
                inSampleSize *= 2
            }
        }
        return inSampleSize.coerceAtLeast(1)
    }

    private fun applyExifRotation(context: Context, uri: Uri, bitmap: Bitmap): Bitmap {
        val orientation = runCatching {
            context.contentResolver.openInputStream(uri)?.use { input ->
                ExifInterface(input).getAttributeInt(
                    ExifInterface.TAG_ORIENTATION,
                    ExifInterface.ORIENTATION_NORMAL
                )
            } ?: ExifInterface.ORIENTATION_NORMAL
        }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)

        val degrees = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> 0f
        }
        if (degrees == 0f) return bitmap

        val matrix = Matrix().apply { postRotate(degrees) }
        val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
        if (rotated !== bitmap) {
            bitmap.recycle()
        }
        return rotated
    }

    suspend fun prepareCompressedImage(
        context: Context,
        uri: Uri,
        productId: String
    ): PreparedProductImage = withContext(Dispatchers.IO) {
        val (initialMime, initialExt) = resolveAllowedMimeAndExt(context, uri)

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        context.contentResolver.openInputStream(uri)?.use { input ->
            BitmapFactory.decodeStream(input, null, bounds)
        } ?: throw IllegalStateException("Unable to read selected image file.")

        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            throw IllegalArgumentException("Selected file is not a valid image.")
        }

        val decodeOpts = BitmapFactory.Options().apply {
            inSampleSize = calculateInSampleSize(bounds.outWidth, bounds.outHeight, MAX_DIM_PX * 2)
        }
        val decoded = context.contentResolver.openInputStream(uri)?.use { input ->
            BitmapFactory.decodeStream(input, null, decodeOpts)
        } ?: throw IllegalStateException("Could not decode the selected photo.")

        var working = applyExifRotation(context, uri, decoded)
        val maxSide = maxOf(working.width, working.height)
        if (maxSide > MAX_DIM_PX) {
            val ratio = MAX_DIM_PX.toDouble() / maxSide.toDouble()
            val targetW = (working.width * ratio).toInt().coerceAtLeast(1)
            val targetH = (working.height * ratio).toInt().coerceAtLeast(1)
            val scaled = Bitmap.createScaledBitmap(working, targetW, targetH, true)
            if (scaled !== working) {
                working.recycle()
                working = scaled
            }
        }

        var outMime = initialMime
        var outExt = initialExt
        var compressedBytes = ByteArray(0)

        fun encodeBitmap(bmp: Bitmap, mime: String, quality: Int): ByteArray {
            val out = ByteArrayOutputStream()
            val fmt = when (mime) {
                "image/png" -> Bitmap.CompressFormat.PNG
                "image/webp" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    Bitmap.CompressFormat.WEBP_LOSSY
                } else {
                    @Suppress("DEPRECATION")
                    Bitmap.CompressFormat.WEBP
                }
                else -> Bitmap.CompressFormat.JPEG
            }
            bmp.compress(fmt, quality, out)
            return out.toByteArray()
        }

        if (outMime == "image/png") {
            compressedBytes = encodeBitmap(working, "image/png", 100)
            if (compressedBytes.size > TARGET_MAX_BYTES) {
                outMime = "image/jpeg"
                outExt = "jpg"
            }
        }

        if (outMime != "image/png") {
            for (q in listOf(84, 74, 62)) {
                compressedBytes = encodeBitmap(working, outMime, q)
                if (compressedBytes.size <= TARGET_MAX_BYTES) break
            }
        }

        var attempts = 0
        while (compressedBytes.size > TARGET_MAX_BYTES && attempts < 2 && maxOf(working.width, working.height) > 480) {
            attempts++
            val nextW = (working.width * 0.78).toInt().coerceAtLeast(1)
            val nextH = (working.height * 0.78).toInt().coerceAtLeast(1)
            val smaller = Bitmap.createScaledBitmap(working, nextW, nextH, true)
            if (smaller !== working) {
                working.recycle()
                working = smaller
            }
            outMime = "image/jpeg"
            outExt = "jpg"
            compressedBytes = encodeBitmap(working, outMime, 72)
        }

        if (compressedBytes.isEmpty() || compressedBytes.size > HARD_MAX_BYTES) {
            working.recycle()
            throw IllegalArgumentException("Compressed photo exceeds maximum 5 MB upload size.")
        }

        val safeBase = sanitizeProductIdBase(productId)
        val fileName = "$safeBase.$outExt"
        val base64 = Base64.encodeToString(compressedBytes, Base64.NO_WRAP)

        PreparedProductImage(
            fileName = fileName,
            mimeType = outMime,
            ext = outExt,
            base64 = base64,
            previewBitmap = working,
            width = working.width,
            height = working.height,
            compressedBytes = compressedBytes.size
        )
    }
}
