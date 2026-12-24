package app.healthdash

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Locks a short text away in what this app keeps. */
interface Vault {
    fun lock(text: String): String

    /** The text again, or null when that can't be done. */
    fun open(locked: String): String?
}

/** With a key that never leaves this phone's own key store, so the text is of no use anywhere else. */
object PhoneVault : Vault {
    private const val STORE = "AndroidKeyStore"
    private const val NAME = "own-database"
    private const val HOW = "AES/GCM/NoPadding"
    private const val IV = 12

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(STORE).apply { load(null) }
        (store.getKey(NAME, null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply { init(spec) }.generateKey()
    }

    override fun lock(text: String): String {
        val c = Cipher.getInstance(HOW).apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.getEncoder().encodeToString(c.iv + c.doFinal(text.toByteArray()))
    }

    override fun open(locked: String): String? = runCatching {
        val b = Base64.getDecoder().decode(locked)
        val c = Cipher.getInstance(HOW).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, IV)) }
        String(c.doFinal(b, IV, b.size - IV))
    }.getOrNull()
}
