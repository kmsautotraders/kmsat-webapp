import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) {
        file.inputStream().use { load(it) }
    }
}

android {
    namespace = "com.kmsautotraders.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.kmsautotraders.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "4.1.0"

        // Set APPS_SCRIPT_URL in local.properties (or CI env); defaults to verified KMS AUTO TRADERS v4.1 deployment
        val scriptUrl = (localProps.getProperty("APPS_SCRIPT_URL")
            ?: System.getenv("APPS_SCRIPT_URL")
            ?: "https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec").trim()
        val webAppBaseUrl = (localProps.getProperty("WEB_APP_BASE_URL")
            ?: System.getenv("WEB_APP_BASE_URL")
            ?: "").trim().trimEnd('/')
        buildConfigField("String", "APPS_SCRIPT_URL", "\"$scriptUrl\"")
        buildConfigField("String", "WEB_APP_BASE_URL", "\"$webAppBaseUrl\"")
        buildConfigField("String", "API_VERSION", "\"4.1\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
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
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.09.03")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.6")
    implementation("androidx.navigation:navigation-compose:2.8.2")

    // Networking & JSON
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.code.gson:gson:2.11.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
    implementation("io.coil-kt:coil-compose:2.7.0")
}
