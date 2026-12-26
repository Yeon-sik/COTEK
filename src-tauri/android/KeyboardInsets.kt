package com.yeonsik.note

import android.app.Activity
import android.view.View
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

// Edge-to-edge WebViews can keep their full layout height under the IME.
// Reserve only its space, leaving system bars and cutouts to the existing CSS.
internal fun Activity.fitKeyboardInsets() {
    val content = findViewById<View>(android.R.id.content)
    val bottom = content.paddingBottom
    val ime = WindowInsetsCompat.Type.ime()
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
        val height = insets.getInsets(ime).bottom
        view.setPadding(view.paddingLeft, view.paddingTop, view.paddingRight, bottom + height)
        // Do not make newer WebViews subtract the keyboard height a second time.
        WindowInsetsCompat.Builder(insets).setInsets(ime, Insets.NONE).build()
    }
    ViewCompat.requestApplyInsets(content)
}
