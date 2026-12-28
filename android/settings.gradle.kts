pluginManagement {
    repositories {
        google()
        // 优先使用 Google 官方 Maven Central 镜像，避免 CI / 共享出口 IP 触发 429 限流
        maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2/") }
        mavenCentral()
    }
}

rootProject.name = "ShibeiLedger"
include(":app")
