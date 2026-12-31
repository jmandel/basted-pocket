plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
}

import java.util.Properties

android {
    namespace = "com.snarked.bastedpocket"
    compileSdk = 36

    defaultConfig {
        // Not the id of version 1, so that both can be installed while the key moves over
        applicationId = "com.joshuamandel.bastedpocket"
        minSdk = 26
        targetSdk = 36
        versionCode = 7
        versionName = "2.5"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        
        // Read configuration from local.properties
        val localProperties = Properties()
        val localPropertiesFile = rootProject.file("local.properties")
        if (localPropertiesFile.exists()) {
            localPropertiesFile.inputStream().use { localProperties.load(it) }
        }
        
        val ghOwner = localProperties.getProperty("ghOwner") ?: "jmandel"
        val ghRepo = localProperties.getProperty("ghRepo") ?: "basted-pocket"
        val ghPath = localProperties.getProperty("ghPath") ?: "links.md"
        
        buildConfigField("String", "BASTED_REPO_OWNER", "\"${ghOwner}\"")
        buildConfigField("String", "BASTED_REPO_NAME", "\"${ghRepo}\"")
        buildConfigField("String", "SITE", "\"${localProperties.getProperty("site") ?: "https://joshuamandel.com/basted-pocket"}\"")
        buildConfigField("String", "LINK_PATH", "\"${ghPath}\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }
    
    // suggest.js, which the site build uses too
    sourceSets.getByName("main").assets.srcDir("../../scripts/shared")
    
    buildFeatures {
        buildConfig = true
        compose = true
    }
    
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
    kotlinOptions {
        jvmTarget = "11"
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.appcompat)
    implementation(libs.material)
    
    // Compose BOM
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    
    // Networking
    implementation(libs.gson)
    implementation(libs.okhttp)
    
    // The setup code: drawing it, and scanning it without needing the camera permission
    implementation(libs.zxing.core)
    implementation(libs.play.services.code.scanner)
    
    // WorkManager
    implementation(libs.androidx.work.runtime.ktx)
    
    // Coroutines
    implementation(libs.kotlinx.coroutines.android)
    
    // Testing
    testImplementation(libs.junit)
    testImplementation(libs.mockwebserver)
    testImplementation(libs.kotlinx.coroutines.test)
    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.espresso.core)
    // androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    
    debugImplementation(libs.androidx.compose.ui.tooling)
    // debugImplementation(libs.androidx.compose.ui.test.manifest)
}