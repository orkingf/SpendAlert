package com.okari.consumereminder.crypto

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey

class DeviceSigner {
    companion object {
        private const val KEYSTORE = "AndroidKeyStore"
        private const val SIGNING_ALIAS = "consume-reminder-device-signing-p256-v1"
        private const val DIGEST_ALIAS = "consume-reminder-local-digest-hmac-v1"
    }

    private val keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }

    private fun signingKeyPair(): KeyPair {
        val privateKey = keyStore.getKey(SIGNING_ALIAS, null)
        val publicKey = keyStore.getCertificate(SIGNING_ALIAS)?.publicKey
        if (privateKey != null && publicKey != null) {
            return KeyPair(publicKey, privateKey as java.security.PrivateKey)
        }
        val generator = KeyPairGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_EC,
            KEYSTORE,
        )
        generator.initialize(
            KeyGenParameterSpec.Builder(
                SIGNING_ALIAS,
                KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY,
            )
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(false)
                .build(),
        )
        return generator.generateKeyPair()
    }

    private fun digestKey(): SecretKey {
        val existing = keyStore.getKey(DIGEST_ALIAS, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_HMAC_SHA256,
            KEYSTORE,
        )
        generator.init(
            KeyGenParameterSpec.Builder(
                DIGEST_ALIAS,
                KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY,
            )
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build(),
        )
        return generator.generateKey()
    }

    fun publicKeyPem(): String {
        val encoded = Base64.encodeToString(
            signingKeyPair().public.encoded,
            Base64.NO_WRAP,
        )
        return buildString {
            appendLine("-----BEGIN PUBLIC KEY-----")
            encoded.chunked(64).forEach(::appendLine)
            append("-----END PUBLIC KEY-----")
        }
    }

    fun sign(canonicalRequest: String): String {
        val signature = Signature.getInstance("SHA256withECDSA")
        signature.initSign(signingKeyPair().private)
        signature.update(canonicalRequest.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(signature.sign(), Base64.NO_WRAP)
    }

    fun localDigest(value: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(digestKey())
        return Base64.encodeToString(
            mac.doFinal(value.toByteArray(Charsets.UTF_8)),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING,
        )
    }
}
