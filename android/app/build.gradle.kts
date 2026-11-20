
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Signing comes from environment variables set by the GitHub workflow from
// repository secrets. Nothing personal is in this file: the dashboard's
// address and your sheet are given to the app on the phone, not built in.
val keystorePath: String? = System.getenv("HD_KEYSTORE")
val versionCodeEnv: Int = (System.getenv("HD_VERSION_CODE") ?: "1").toInt()

android {
    namespace = "app.healthdash"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.healthdash"
        minSdk = 26
        targetSdk = 35
        versionCode = versionCodeEnv
        versionName = "1.0.$versionCodeEnv"
    }

    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("HD_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("HD_KEY_ALIAS")
                keyPassword = System.getenv("HD_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.5.0")
    implementation("com.google.android.gms:play-services-auth:21.2.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.8.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}
