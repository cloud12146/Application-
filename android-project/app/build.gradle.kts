plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

android {
    namespace = "com.jarvis.operator"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.jarvis.operator"
        minSdk = 28
        targetSdk = 35
        versionCode = 3
        versionName = "3.0.0"

        // Target: OnePlus Nord CE 3 Lite 5G (CPH2467, Android 15, ARM64)
        ndk {
            abiFilters += listOf("arm64-v8a")
        }

        buildConfigField("String", "TARGET_DEVICE_MODEL", "\"CPH2467\"")
        buildConfigField("String", "DEFAULT_AI_PROVIDER", "\"google-gemini\"")
        buildConfigField("String", "DEFAULT_GEMINI_MODEL", "\"gemini-3.5-flash-lite\"")
        buildConfigField("String", "DEFAULT_GEMINI_TTS_MODEL", "\"gemini-3.8-flash-tts\"")
        buildConfigField(
            "String",
            "JARVIS_PROXY_BASE_URL",
            "\"https://ais-dev-42v2fyufavcth7w7y3z4fx-866678119202.asia-southeast1.run.app\""
        )
        buildConfigField(
            "String",
            "JARVIS_DEV_PROXY_BASE_URL",
            "\"https://ais-dev-42v2fyufavcth7w7y3z4fx-866678119202.asia-southeast1.run.app\""
        )
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            applicationIdSuffix = ".debug"
            isDebuggable = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom.alt))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)
    implementation(libs.androidx.security.crypto)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.okhttp)
    testImplementation(libs.junit)
}
