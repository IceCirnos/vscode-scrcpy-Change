const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

function run(cmd, cwd = root) {
    console.log(`\n> ${cmd}\n`);
    execSync(cmd, { cwd, stdio: 'inherit' });
}

function clean(dir) {
    const fullPath = path.join(root, dir);
    if (fs.existsSync(fullPath)) {
        console.log(`Cleaning ${dir}...`);
        fs.rmSync(fullPath, { recursive: true, force: true });
    }
}

// Keep the previous three packaged versions (newest three existing VSIX files);
// the new build adds one more on top of them.
const KEEP_PREVIOUS_VERSIONS = 3;

function pruneVsixFiles() {
    const files = fs
        .readdirSync(root)
        .filter((file) => file.endsWith('.vsix'))
        .map((file) => {
            const fullPath = path.join(root, file);
            return { file, fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
    files.slice(KEEP_PREVIOUS_VERSIONS).forEach(({ file, fullPath }) => {
        console.log(`Removing old ${file}...`);
        fs.unlinkSync(fullPath);
    });
}

console.log('========================================');
console.log('  Building VS Code Scrcpy Enhanced Extension');
console.log('========================================\n');

// Step 1: Clean old build artifacts
console.log('Step 1: Cleaning old build artifacts...');
clean('dist');
clean('out');
clean('webview-ui/dist');
pruneVsixFiles();

// Step 2: Type check
console.log('\nStep 2: Type checking...');
run('npm run typecheck');

// Step 3: Bundle extension (minified)
console.log('\nStep 3: Bundling extension...');
run('npm run bundle -- --minify');

// Step 4: Build webview
console.log('\nStep 4: Building webview...');
run('npm run compile:webview');

// Step 5: Package VSIX
console.log('\nStep 5: Packaging VSIX...');
run('npm run package:vsix');

console.log('\n========================================');
console.log('  Build complete! VSIX file is ready.');
console.log('========================================\n');
