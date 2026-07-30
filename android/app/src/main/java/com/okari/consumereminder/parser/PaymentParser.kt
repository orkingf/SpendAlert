package com.okari.consumereminder.parser

import com.okari.consumereminder.model.Confidence
import com.okari.consumereminder.model.EventType
import com.okari.consumereminder.model.NotificationSnapshot
import com.okari.consumereminder.model.ParsedPayment
import com.okari.consumereminder.model.Platform
import java.math.BigDecimal
import java.math.RoundingMode

class PaymentParser {
    companion object {
        const val VERSION = "rules-1"
        const val WECHAT_PACKAGE = "com.tencent.mm"
        const val ALIPAY_PACKAGE = "com.eg.android.AlipayGphone"

        val ALLOWED_PACKAGES = setOf(WECHAT_PACKAGE, ALIPAY_PACKAGE)
    }

    private val paymentWords = listOf("支付成功", "付款成功", "已支付", "消费", "扣款", "交易成功")
    private val refundWords = listOf("退款成功", "已退款", "退款到账")
    private val incomeWords = listOf("收款成功", "已收款", "到账", "收款")
    private val amountRegex = Regex(
        """(?:(?:人民币|RMB|CNY|￥|¥)\s*(\d{1,9}(?:\.\d{1,2})?)\s*(?:元|人民币)?|(\d{1,9}(?:\.\d{1,2})?)\s*(?:元|人民币))""",
        RegexOption.IGNORE_CASE,
    )
    private val merchantRegex = Regex(
        """(?:商户|收款方|付款给|交易对象)\s*[:：]?\s*([^，,。；;\n]{1,40})""",
    )
    private val safeWechatTitle = Regex("""微信支付|支付助手|服务通知|支付通知""")
    private val safeWechatChannel = Regex("""pay|wallet|transaction|service""", RegexOption.IGNORE_CASE)

    fun parse(snapshot: NotificationSnapshot): ParsedPayment? {
        if (snapshot.packageName !in ALLOWED_PACKAGES) return null
        val content = snapshot.combinedText.trim()
        if (content.isBlank()) return null

        val platform = if (snapshot.packageName == ALIPAY_PACKAGE) {
            Platform.ALIPAY
        } else {
            Platform.WECHAT
        }

        // WeChat chat notifications share the same package. Require a payment-specific
        // sender title or channel before any text is considered for upload.
        if (
            platform == Platform.WECHAT &&
            !safeWechatTitle.containsMatchIn(snapshot.title) &&
            !safeWechatChannel.containsMatchIn(snapshot.channelId)
        ) {
            return null
        }

        val eventType = when {
            refundWords.any(content::contains) -> EventType.REFUND
            incomeWords.any(content::contains) -> EventType.INCOME
            paymentWords.any(content::contains) -> EventType.PAYMENT
            else -> return null
        }

        val keywordPositions = when (eventType) {
            EventType.PAYMENT -> paymentWords
            EventType.REFUND -> refundWords
            EventType.INCOME -> incomeWords
        }.mapNotNull { word ->
            content.indexOf(word).takeIf { it >= 0 }
        }
        val amountMatches = amountRegex.findAll(content).toList()
        if (amountMatches.isEmpty()) return null

        val keywordPosition = keywordPositions.minOrNull() ?: 0
        val selectedAmount = amountMatches.minByOrNull { match ->
            kotlin.math.abs(match.range.first - keywordPosition)
        } ?: return null
        val amountText = selectedAmount.groupValues[1]
            .ifBlank { selectedAmount.groupValues[2] }
        val yuan = amountText.toBigDecimalOrNull() ?: return null
        val amountFen = yuan.multiply(BigDecimal(100))
            .setScale(0, RoundingMode.UNNECESSARY)
            .longValueExact()
        if (amountFen <= 0 || amountFen > 999_999_999_999L) return null

        val merchant = merchantRegex.find(content)
            ?.groupValues
            ?.getOrNull(1)
            ?.trim()
            ?.takeIf { it.isNotBlank() }

        val knownTemplate = when (platform) {
            Platform.ALIPAY -> snapshot.title.contains("支付宝") ||
                Regex("""成功(?:支付|付款)|退款成功|收款成功""").containsMatchIn(content)
            Platform.WECHAT -> safeWechatTitle.containsMatchIn(snapshot.title) &&
                Regex("""成功|到账""").containsMatchIn(content)
        }
        val confidence = when {
            knownTemplate && merchant != null -> Confidence.HIGH
            knownTemplate -> Confidence.MEDIUM
            else -> Confidence.LOW
        }

        return ParsedPayment(
            platform = platform,
            eventType = eventType,
            amountFen = amountFen,
            merchant = if (confidence == Confidence.LOW) null else merchant,
            confidence = confidence,
        )
    }
}
