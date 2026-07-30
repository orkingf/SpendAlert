package com.okari.consumereminder.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val Ink = Color(0xFF15372F)
val Paper = Color(0xFFFFFDF8)
val Canvas = Color(0xFFF5F1E8)
val Gold = Color(0xFFD2A64A)
val Coral = Color(0xFFCA624D)
val Mint = Color(0xFF4F8972)

private val ConsumeColors = lightColorScheme(
    primary = Ink,
    onPrimary = Paper,
    secondary = Gold,
    onSecondary = Ink,
    tertiary = Mint,
    error = Coral,
    background = Canvas,
    onBackground = Ink,
    surface = Paper,
    onSurface = Ink,
    surfaceVariant = Color(0xFFEEE8DC),
    onSurfaceVariant = Color(0xFF5F706A),
)

@Composable
fun ConsumeReminderTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = ConsumeColors,
        content = content,
    )
}
