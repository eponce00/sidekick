const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')

// Use the .NET Framework compiler and Windows metadata already on the build machine.
// No end-user compiler, SDK, network download or script interpreter is needed.
function buildWindowsHelpers() {
  if (process.platform !== 'win32') return
  const root = process.env.SystemRoot || 'C:\\Windows'
  const framework = join(root, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
  const metadata = join(root, 'System32', 'WinMetadata')
  const output = resolve(__dirname, '../build/windows-helpers')
  mkdirSync(output, { recursive: true })
  const winrt = ['System.Runtime.dll', 'System.Runtime.InteropServices.WindowsRuntime.dll'].map(
    (file) => join(framework, file)
  )
  const hashes = {}
  function compile(name, sources, references = [], namespaces = []) {
    const refs = [...references]
    if (namespaces.length)
      refs.push(...winrt, ...namespaces.map((ns) => join(metadata, 'Windows.' + ns + '.winmd')))
    execFileSync(
      join(framework, 'csc.exe'),
      [
        '/nologo',
        '/platform:x64',
        '/optimize+',
        '/codepage:65001',
        '/warnaserror+',
        '/out:' + join(output, 'SideKick.' + name + '.exe'),
        ...refs.map((ref) => '/reference:' + ref),
        ...sources
      ],
      { cwd: resolve(__dirname, '../src/main/windows'), stdio: 'inherit' }
    )
    const filename = 'SideKick.' + name + '.exe'
    hashes[filename] = createHash('sha256')
      .update(readFileSync(join(output, filename)))
      .digest('hex')
  }
  compile('Ocr', ['Ocr.cs'], [], ['Foundation', 'Storage', 'Graphics', 'Media', 'Globalization'])
  compile(
    'Discovery',
    ['Discovery.cs', 'WindowInfo.cs'],
    ['System.Management.dll'],
    ['Foundation', 'Management', 'ApplicationModel', 'Storage']
  )
  compile(
    'Automation',
    ['Automation.cs', 'WindowInfo.cs', 'WindowActions.cs'],
    ['WindowsBase', 'UIAutomationClient', 'UIAutomationTypes'].map((name) =>
      join(framework, 'WPF', name + '.dll')
    )
  )
  writeFileSync(join(output, 'manifest.json'), JSON.stringify(hashes))
}
module.exports = { buildWindowsHelpers }
if (require.main === module) buildWindowsHelpers()
