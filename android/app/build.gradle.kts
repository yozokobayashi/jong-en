import java.util.Properties

plugins {
    id("com.android.application")
    kotlin("android")
}

/*
 * 署名鍵は公開リポジトリに置かない。場所は環境変数 JONGEN_KEYSTORE か local.properties の jongen.keystore で渡す。
 * 無ければその機械の debug 鍵になる（別の鍵の版は上書きインストールできない）。
 */
val localProps = Properties().apply {
    rootProject.file("local.properties").takeIf { it.isFile }?.inputStream()?.use { load(it) }
}
val keystorePath: String? = System.getenv("JONGEN_KEYSTORE") ?: localProps.getProperty("jongen.keystore")

android {
    namespace = "dev.jongen.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.jongen.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 11
        versionName = "0.6.4"
        resourceConfigurations += listOf("ja")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    signingConfigs {
        if (keystorePath != null) getByName("debug") {
            storeFile = file(keystorePath)
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("debug")
        }
    }
}

/** ゲーム本体はリポジトリ直下の index.html ひとつ。ビルドのたびに写して同梱する。 */
abstract class CopyGame : DefaultTask() {
    @get:InputFile @get:PathSensitive(PathSensitivity.NONE)
    abstract val source: RegularFileProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun run() {
        val html = source.get().asFile
        html.copyTo(outputDir.get().file("index.html").asFile, overwrite = true)
    }
}

val copyGame = tasks.register<CopyGame>("copyGame") {
    source.set(rootProject.file("../index.html"))
}

androidComponents.onVariants { variant ->
    variant.sources.assets?.addGeneratedSourceDirectory(copyGame, CopyGame::outputDir)
}

dependencies {
    implementation(project(":core"))
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
}
