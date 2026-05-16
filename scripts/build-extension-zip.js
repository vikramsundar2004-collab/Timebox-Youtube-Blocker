const archiverPackage = require("archiver");
const fs = require("fs");
const path = require("path");
const archiver = archiverPackage.default || archiverPackage;

const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, "dist");
const outputPath = path.join(outputDir, "timebox-youtube-blocker.zip");
const extensionFiles = [
  "manifest.json",
  "background.js",
  "content-blocker.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "blocked.html",
  "blocked.css",
  "blocked.js",
  "options.html",
  "options.css",
  "options.js",
  "README.md"
];

fs.mkdirSync(outputDir, { recursive: true });

const output = fs.createWriteStream(outputPath);
const archive = createZipArchive();

output.on("close", () => {
  console.log(`Extension package written to ${outputPath}`);
});

archive.on("error", (error) => {
  throw error;
});

archive.pipe(output);

for (const file of extensionFiles) {
  archive.file(path.join(root, file), { name: file });
}

archive.finalize();

function createZipArchive() {
  if (typeof archiver === "function") {
    return archiver("zip", { zlib: { level: 9 } });
  }

  return new archiver.ZipArchive({ zlib: { level: 9 } });
}
