plugins {
    kotlin("jvm")
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

dependencies {
    // Android には本体が入っているので、アプリへは持ち込まない。
    compileOnly("org.json:json:20240303")
    testImplementation("org.json:json:20240303")
    testImplementation(kotlin("test-junit"))
    testImplementation("junit:junit:4.13.2")
}

tasks.test {
    useJUnit()
    systemProperty("file.encoding", "UTF-8")
}

/** tools/e2e.js が java を直接起動するためのクラスパス。 */
tasks.register("writeTestClasspath") {
    val cp = sourceSets.test.get().runtimeClasspath
    val out = layout.buildDirectory.file("test-classpath.txt")
    inputs.files(cp)
    outputs.file(out)
    doLast { out.get().asFile.writeText(cp.asPath) }
}
