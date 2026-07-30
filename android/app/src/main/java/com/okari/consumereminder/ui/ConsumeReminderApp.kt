package com.okari.consumereminder.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Divider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.okari.consumereminder.data.LocalQueueItem
import com.okari.consumereminder.data.QueueState
import com.okari.consumereminder.model.Platform
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
fun ConsumeReminderApp(
    viewModel: AppViewModel,
    onOpenNotificationAccess: () -> Unit,
    onOpenAppSettings: () -> Unit,
    onOpenBatterySettings: () -> Unit,
    onShareDiagnostic: (String) -> Unit,
) {
    val state by viewModel.state.collectAsState()
    val scope = rememberCoroutineScope()
    var diagnosticPreview by remember { mutableStateOf<String?>(null) }

    if (!state.consentAccepted) {
        ConsentScreen(onAccept = viewModel::acceptConsent)
        return
    }

    Scaffold(containerColor = Canvas) { padding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(
                start = 20.dp,
                end = 20.dp,
                top = 24.dp,
                bottom = 48.dp,
            ),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item {
                AppHeader(paused = state.paused, pendingCount = state.pendingCount)
            }
            if (state.message != null || state.error != null) {
                item {
                    MessageBanner(
                        text = state.error ?: state.message.orEmpty(),
                        error = state.error != null,
                        onDismiss = viewModel::clearMessage,
                    )
                }
            }
            item {
                StatusCard(
                    paired = state.paired,
                    listenerEnabled = state.listenerEnabled,
                    paused = state.paused,
                    pendingCount = state.pendingCount,
                    deviceName = state.deviceName,
                    onPauseChanged = viewModel::setPaused,
                    onOpenNotificationAccess = onOpenNotificationAccess,
                )
            }
            if (!state.paired) {
                item {
                    PairingCard(
                        initialApiBaseUrl = state.apiBaseUrl,
                        initialDeviceName = state.deviceName,
                        pairing = state.pairing,
                        onPair = viewModel::pair,
                    )
                }
            }
            item {
                SectionTitle(
                    eyebrow = "本地队列",
                    title = "最近捕获",
                    subtitle = "原文加密保存在本机；已上传原文 7 天后自动清除。",
                )
            }
            if (state.recent.isEmpty()) {
                item {
                    EmptyQueue()
                }
            } else {
                items(state.recent, key = LocalQueueItem::eventId) { entity ->
                    QueueItem(
                        entity = entity,
                        onExport = {
                            scope.launch {
                                diagnosticPreview = viewModel.diagnosticText(entity.eventId)
                            }
                        },
                        onDelete = { viewModel.deleteLocal(entity.eventId) },
                    )
                }
            }
            item {
                OppoChecklist(
                    onOpenAppSettings = onOpenAppSettings,
                    onOpenBatterySettings = onOpenBatterySettings,
                )
            }
            item {
                PrivacyFooter()
            }
        }
    }

    diagnosticPreview?.let { preview ->
        AlertDialog(
            onDismissRequest = { diagnosticPreview = null },
            title = { Text("检查脱敏样本") },
            text = {
                Text(
                    text = preview,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 14,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        onShareDiagnostic(preview)
                        diagnosticPreview = null
                    },
                ) {
                    Text("确认并分享")
                }
            },
            dismissButton = {
                TextButton(onClick = { diagnosticPreview = null }) {
                    Text("取消")
                }
            },
        )
    }
}

@Composable
private fun ConsentScreen(onAccept: () -> Unit) {
    var checked by rememberSaveable { mutableStateOf(false) }
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Canvas)
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(24.dp),
            colors = CardDefaults.cardColors(containerColor = Paper),
            elevation = CardDefaults.cardElevation(8.dp),
        ) {
            Column(
                modifier = Modifier.padding(28.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                BrandMark()
                Text(
                    text = "先把边界说清楚",
                    fontSize = 30.sp,
                    fontWeight = FontWeight.Bold,
                    color = Ink,
                )
                Text(
                    text = "消费提醒会在你手动开启“通知使用权”后，只处理支付宝和微信的支付、退款或收款通知。其他 App 通知会立即丢弃。",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                PrivacyPoint("通知原文只在手机加密保存，不上传云端")
                PrivacyPoint("B 只能看到金额、平台、类型和可靠提取的商户")
                PrivacyPoint("暂停期间不采集，也不会在恢复后追溯")
                PrivacyPoint("本系统不替代支付宝或微信官方账单")
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Checkbox(checked = checked, onCheckedChange = { checked = it })
                    Text(
                        text = "我已知情，并同意为共同账本开启采集。",
                        modifier = Modifier.weight(1f),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
                Button(
                    onClick = onAccept,
                    enabled = checked,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(52.dp),
                ) {
                    Text("同意并继续")
                }
            }
        }
    }
}

@Composable
private fun BrandMark() {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            modifier = Modifier
                .size(44.dp)
                .clip(CircleShape)
                .background(Ink),
            contentAlignment = Alignment.Center,
        ) {
            Text("共", color = Paper, fontWeight = FontWeight.Bold, fontSize = 18.sp)
        }
        Spacer(Modifier.width(12.dp))
        Column {
            Text("共同账本", color = Ink, fontWeight = FontWeight.Bold)
            Text("消费提醒", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 11.sp)
        }
    }
}

@Composable
private fun PrivacyPoint(text: String) {
    Row(verticalAlignment = Alignment.Top) {
        Text("◎", color = Gold, fontWeight = FontWeight.Bold)
        Spacer(Modifier.width(10.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun AppHeader(paused: Boolean, pendingCount: Int) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        BrandMark()
        Text(
            text = when {
                paused -> "共享已暂停"
                pendingCount > 0 -> "$pendingCount 条待传"
                else -> "队列已同步"
            },
            color = if (paused) Coral else Mint,
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun MessageBanner(text: String, error: Boolean, onDismiss: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (error) Color(0xFFF5DDD7) else Color(0xFFDCEBE3))
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = text,
            modifier = Modifier.weight(1f),
            color = if (error) Color(0xFF934536) else Color(0xFF356C58),
            style = MaterialTheme.typography.bodySmall,
        )
        TextButton(onClick = onDismiss) { Text("关闭") }
    }
}

@Composable
private fun StatusCard(
    paired: Boolean,
    listenerEnabled: Boolean,
    paused: Boolean,
    pendingCount: Int,
    deviceName: String,
    onPauseChanged: (Boolean) -> Unit,
    onOpenNotificationAccess: () -> Unit,
) {
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = Ink),
    ) {
        Column(
            modifier = Modifier.padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            Text("同步状态", color = Gold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text(
                text = when {
                    paused -> "A 主动暂停了共享"
                    !listenerEnabled -> "还差通知使用权"
                    !paired -> "等待与 B 的账本配对"
                    else -> "消费提醒正在守候"
                },
                color = Paper,
                fontSize = 25.sp,
                fontWeight = FontWeight.Bold,
            )
            Text(
                text = "$deviceName · ${if (paired) "已配对" else "未配对"} · $pendingCount 条待传",
                color = Paper.copy(alpha = 0.65f),
                style = MaterialTheme.typography.bodySmall,
            )
            if (!listenerEnabled) {
                Button(
                    onClick = onOpenNotificationAccess,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = Gold,
                        contentColor = Ink,
                    ),
                ) {
                    Text("开启通知使用权")
                }
            }
            Divider(color = Paper.copy(alpha = 0.14f))
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("暂停共享", color = Paper, fontWeight = FontWeight.SemiBold)
                    Text(
                        "暂停后不采集新通知，已有队列暂不发送。",
                        color = Paper.copy(alpha = 0.58f),
                        fontSize = 11.sp,
                    )
                }
                Switch(checked = paused, onCheckedChange = onPauseChanged)
            }
        }
    }
}

@Composable
private fun PairingCard(
    initialApiBaseUrl: String,
    initialDeviceName: String,
    pairing: Boolean,
    onPair: (String, String, String) -> Unit,
) {
    var apiBaseUrl by rememberSaveable(initialApiBaseUrl) { mutableStateOf(initialApiBaseUrl) }
    var pairingCode by rememberSaveable { mutableStateOf("") }
    var deviceName by rememberSaveable(initialDeviceName) { mutableStateOf(initialDeviceName) }
    Card(
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = Paper),
    ) {
        Column(
            modifier = Modifier.padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(13.dp),
        ) {
            SectionTitle(
                eyebrow = "连接 B 的账本",
                title = "输入一次性配对码",
                subtitle = "配对码由 B 的网页生成，10 分钟有效。",
            )
            OutlinedTextField(
                value = apiBaseUrl,
                onValueChange = { apiBaseUrl = it },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("HTTPS API 地址") },
                placeholder = { Text("https://example.com") },
                singleLine = true,
            )
            OutlinedTextField(
                value = pairingCode,
                onValueChange = { value -> pairingCode = value.filter(Char::isDigit).take(8) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("8 位配对码") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                singleLine = true,
            )
            OutlinedTextField(
                value = deviceName,
                onValueChange = { deviceName = it.take(40) },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("设备名称") },
                singleLine = true,
            )
            Button(
                onClick = { onPair(apiBaseUrl.trim(), pairingCode, deviceName.trim()) },
                enabled = !pairing,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
            ) {
                Text(if (pairing) "正在安全配对…" else "配对设备")
            }
        }
    }
}

@Composable
private fun SectionTitle(eyebrow: String, title: String, subtitle: String) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Text(
            text = eyebrow,
            color = Color(0xFF9C772B),
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 1.sp,
        )
        Text(text = title, color = Ink, fontSize = 23.sp, fontWeight = FontWeight.Bold)
        Text(
            text = subtitle,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodySmall,
        )
    }
}

@Composable
private fun QueueItem(
    entity: LocalQueueItem,
    onExport: () -> Unit,
    onDelete: () -> Unit,
) {
    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Paper),
    ) {
        Column(modifier = Modifier.padding(18.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(9.dp)
                            .clip(CircleShape)
                            .background(
                                if (entity.platform == Platform.ALIPAY) {
                                    Color(0xFF2279D3)
                                } else {
                                    Color(0xFF32A85B)
                                },
                            ),
                    )
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(
                            if (entity.platform == Platform.ALIPAY) "支付宝" else "微信",
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            formatTime(entity.occurredAt),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            fontSize = 11.sp,
                        )
                    }
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text(
                        "¥${String.format(Locale.CHINA, "%.2f", entity.amountFen / 100.0)}",
                        color = Ink,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        when (entity.state) {
                            QueueState.UPLOADED.name -> "已上传"
                            QueueState.ERROR.name -> "等待重试"
                            else -> "待上传"
                        },
                        color = when (entity.state) {
                            QueueState.UPLOADED.name -> Mint
                            QueueState.ERROR.name -> Coral
                            else -> Color(0xFF9C772B)
                        },
                        fontSize = 11.sp,
                    )
                }
            }
            Spacer(Modifier.height(12.dp))
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End,
            ) {
                TextButton(onClick = onExport) { Text("导出脱敏样本") }
                TextButton(onClick = onDelete, colors = ButtonDefaults.textButtonColors(contentColor = Coral)) {
                    Text("删除本地记录")
                }
            }
        }
    }
}

@Composable
private fun EmptyQueue() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Paper.copy(alpha = 0.72f))
            .padding(34.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            "还没有识别到支付通知。\n完成权限设置后，可先进行一笔小额测试。",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
private fun OppoChecklist(
    onOpenAppSettings: () -> Unit,
    onOpenBatterySettings: () -> Unit,
) {
    Card(
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = Color(0xFFEEE8DC)),
    ) {
        Column(
            modifier = Modifier.padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            SectionTitle(
                eyebrow = "ColorOS 检查",
                title = "让后台任务有机会工作",
                subtitle = "不同版本菜单名称会有差异，下列设置需要在 OPPO 系统中人工确认。",
            )
            ChecklistItem("允许后台活动，并将电池使用设为“不限制”")
            ChecklistItem("允许自启动或关联启动")
            ChecklistItem("确保支付宝、微信的支付通知没有关闭")
            ChecklistItem("不要强制停止本 App；重启后检查通知使用权")
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(
                    onClick = onOpenAppSettings,
                    modifier = Modifier.weight(1f),
                ) {
                    Text("应用设置")
                }
                OutlinedButton(
                    onClick = onOpenBatterySettings,
                    modifier = Modifier.weight(1f),
                ) {
                    Text("电池设置")
                }
            }
        }
    }
}

@Composable
private fun ChecklistItem(text: String) {
    Row(verticalAlignment = Alignment.Top) {
        Text("✓", color = Mint, fontWeight = FontWeight.Bold)
        Spacer(Modifier.width(10.dp))
        Text(text, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun PrivacyFooter() {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 18.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("通知原文从不上云", color = Ink, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(4.dp))
        Text(
            "正式月度核对应以支付宝、微信官方账单为准。",
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            fontSize = 11.sp,
        )
    }
}

private fun formatTime(value: String): String = runCatching {
    DateTimeFormatter.ofPattern("MM-dd HH:mm")
        .withZone(ZoneId.of("Asia/Shanghai"))
        .format(Instant.parse(value))
}.getOrDefault(value)
