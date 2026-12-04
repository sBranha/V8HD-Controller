plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// One version number for the whole project: read it from the desktop app's package.json
val appVersion: String = Regex("\"version\"\\s*:\\s*\"([0-9]+\\.[0-9]+\\.[0-9]+)\"")
    .find(rootProject.file("../package.json").readText())!!.groupValues[1]
val (vMajor, vMinor, vPatch) = appVersion.split(".").map { it.toInt() }

android {
    namespace = "com.sbranha.v8hdcontroller"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.sbranha.v8hdcontroller"
        minSdk = 26
        targetSdk = 34
        versionCode = vMajor * 10000 + vMinor * 100 + vPatch
        versionName = appVersion
    }

    // Release signing key comes from the CI secret ANDROID_KEYSTORE_B64 (never stored in the repo).
    // Without it the APK is signed with a throwaway debug key, so updates must be installed
    // after uninstalling the old version.
    val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
    val hasReleaseKey = !ksPath.isNullOrBlank() && file(ksPath).exists()

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = file(ksPath!!)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "v8hd"
                keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = if (hasReleaseKey) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

// The picker screen shares the desktop app's stylesheet
val copySharedStyle by tasks.registering(Copy::class) {
    from(rootProject.file("../ui/style.css"))
    into(layout.projectDirectory.dir("src/main/assets"))
}
tasks.named("preBuild") { dependsOn(copySharedStyle) }

dependencies {
    // FileProvider: hands the downloaded update to Android's installer
    implementation("androidx.core:core:1.12.0")
}
