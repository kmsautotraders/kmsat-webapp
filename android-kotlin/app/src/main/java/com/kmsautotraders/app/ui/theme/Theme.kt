package com.kmsautotraders.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val KmsGreenPrimary = Color(0xFF15803D)
val KmsGreenBright = Color(0xFF22C55E)
val KmsGreenDarkContainer = Color(0xFF14532D)
val KmsDarkBg = Color(0xFF09090B)
val KmsDarkSurface = Color(0xFF18181B)
val KmsLightBg = Color(0xFFF8FAFC)
val KmsLightSurface = Color(0xFFFFFFFF)
val KmsAlertRed = Color(0xFFDC2626)
val KmsWarnAmber = Color(0xFFD97706)

private val LightColors = lightColorScheme(
    primary = KmsGreenPrimary,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDCFCE7),
    onPrimaryContainer = Color(0xFF052E16),
    secondary = Color(0xFF1E293B),
    onSecondary = Color.White,
    background = KmsLightBg,
    onBackground = Color(0xFF0F172A),
    surface = KmsLightSurface,
    onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFF1F5F9),
    onSurfaceVariant = Color(0xFF475569),
    error = KmsAlertRed
)

private val DarkColors = darkColorScheme(
    primary = KmsGreenBright,
    onPrimary = Color(0xFF052E16),
    primaryContainer = KmsGreenDarkContainer,
    onPrimaryContainer = Color(0xFFDCFCE7),
    secondary = Color(0xFF334155),
    onSecondary = Color.White,
    background = KmsDarkBg,
    onBackground = Color(0xFFF4F4F5),
    surface = KmsDarkSurface,
    onSurface = Color(0xFFF4F4F5),
    surfaceVariant = Color(0xFF27272A),
    onSurfaceVariant = Color(0xFFA1A1AA),
    error = Color(0xFFF87171)
)

@Composable
fun KmsTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}
