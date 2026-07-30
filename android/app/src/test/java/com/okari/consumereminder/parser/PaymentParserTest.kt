package com.okari.consumereminder.parser

import com.okari.consumereminder.model.Confidence
import com.okari.consumereminder.model.EventType
import com.okari.consumereminder.model.NotificationSnapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PaymentParserTest {
    private val parser = PaymentParser()

    @Test
    fun parsesAlipayPayment() {
        val result = parser.parse(
            snapshot(
                packageName = PaymentParser.ALIPAY_PACKAGE,
                title = "支付宝",
                text = "付款成功 28.50 元，商户：全家便利店",
            ),
        )
        assertEquals(EventType.PAYMENT, result?.eventType)
        assertEquals(2850L, result?.amountFen)
        assertEquals("全家便利店", result?.merchant)
        assertEquals(Confidence.HIGH, result?.confidence)
    }

    @Test
    fun parsesRefundBeforeGenericPaymentWords() {
        val result = parser.parse(
            snapshot(
                packageName = PaymentParser.ALIPAY_PACKAGE,
                title = "支付宝退款成功",
                text = "退款成功 9.90 元，商户：滴滴出行",
            ),
        )
        assertEquals(EventType.REFUND, result?.eventType)
        assertEquals(990L, result?.amountFen)
    }

    @Test
    fun rejectsWechatChatEvenWhenItMentionsPayment() {
        assertNull(
            parser.parse(
                snapshot(
                    packageName = PaymentParser.WECHAT_PACKAGE,
                    title = "小王",
                    text = "我支付成功 28 元了",
                    channelId = "message",
                ),
            ),
        )
    }

    @Test
    fun acceptsWechatPaymentChannelWithoutLeakingUnknownMerchant() {
        val result = parser.parse(
            snapshot(
                packageName = PaymentParser.WECHAT_PACKAGE,
                title = "微信支付",
                text = "支付成功 ¥16.80",
                channelId = "wallet_pay",
            ),
        )
        assertEquals(1680L, result?.amountFen)
        assertNull(result?.merchant)
    }

    @Test
    fun rejectsEventsWithoutAmount() {
        assertNull(
            parser.parse(
                snapshot(
                    packageName = PaymentParser.ALIPAY_PACKAGE,
                    title = "支付宝",
                    text = "付款成功",
                ),
            ),
        )
    }

    @Test
    fun rejectsBareNumbersThatAreNotAmounts() {
        assertNull(
            parser.parse(
                snapshot(
                    packageName = PaymentParser.ALIPAY_PACKAGE,
                    title = "支付宝",
                    text = "付款成功，订单 202607291425",
                ),
            ),
        )
    }

    @Test
    fun parsesWechatIncome() {
        val result = parser.parse(
            snapshot(
                packageName = PaymentParser.WECHAT_PACKAGE,
                title = "微信支付",
                text = "收款成功 52.00 元",
                channelId = "wallet_pay",
            ),
        )
        assertEquals(EventType.INCOME, result?.eventType)
        assertEquals(5200L, result?.amountFen)
    }

    @Test
    fun lowConfidenceTemplateNeverReturnsMerchant() {
        val result = parser.parse(
            snapshot(
                packageName = PaymentParser.ALIPAY_PACKAGE,
                title = "交易提醒",
                text = "消费人民币12.30元，商户：不可靠文本",
            ),
        )
        assertEquals(Confidence.LOW, result?.confidence)
        assertNull(result?.merchant)
    }

    @Test
    fun rejectsNonAllowlistedPackagesBeforeParsing() {
        assertNull(
            parser.parse(
                snapshot(
                    packageName = "com.example.chat",
                    title = "支付成功",
                    text = "付款成功 28.00 元",
                ),
            ),
        )
    }

    private fun snapshot(
        packageName: String,
        title: String,
        text: String,
        channelId: String = "default",
    ) = NotificationSnapshot(
        packageName = packageName,
        notificationKey = "key",
        postedAt = 1_753_770_000_000,
        title = title,
        text = text,
        bigText = "",
        subText = "",
        textLines = emptyList(),
        channelId = channelId,
    )
}
