# Deploiement sur GitHub Pages sans git : un seul commit par l'API GitHub (tout ou rien).
# Le jeton est lu dans un fichier hors du depot, jamais affiche ni envoye ailleurs qu'a api.github.com.
#   Apercu  : powershell -File tools\deploy.ps1 -DryRun
#   Envoi   : powershell -File tools\deploy.ps1 -Message "v18 + Preparation p1"
param(
  [switch]$DryRun,
  [string]$Message = "Mise a jour Ring Mapping",
  [string]$Repo = "abruyelle/ring-mapping",
  [string]$TokenFile = "$env:USERPROFILE\.ring-mapping-github-token"
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Root = Split-Path -Parent $PSScriptRoot

# Seuls ces fichiers et dossiers partent. Jamais private/, dist/, ni donnees de projet.
$RootFiles = 'index.html','styles.css','sw.js','manifest.webmanifest','icon-192.png','icon-512.png','serve.mjs','package.json','.gitignore'
$Dirs = 'js','lib','prep','tests','tools'
$Never = '\\(private|dist|node_modules)\\|\.csv$|\.ringproject\.json$|token'

$files = @()
foreach ($f in $RootFiles) { if (Test-Path "$Root\$f") { $files += Get-Item "$Root\$f" } }
foreach ($d in $Dirs) { if (Test-Path "$Root\$d") { $files += Get-ChildItem "$Root\$d" -Recurse -File } }
$files = $files | Where-Object { $_.FullName -notmatch $Never }

function Get-BlobSha([byte[]]$bytes) {
  $head = [Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)`0")
  $sha = [Security.Cryptography.SHA1]::Create()
  ($sha.ComputeHash([byte[]]($head + $bytes)) | ForEach-Object { $_.ToString('x2') }) -join ''
}

$token = if (Test-Path $TokenFile) { (Get-Content $TokenFile -Raw).Trim() } else { '' }
if (-not $token) { throw "Jeton introuvable : creez le fichier $TokenFile (voir instructions)." }
$H = @{ Authorization = "Bearer $token"; Accept = 'application/vnd.github+json'; 'X-GitHub-Api-Version' = '2022-11-28'; 'User-Agent' = 'ring-mapping-deploy' }
$Api = "https://api.github.com/repos/$Repo"
function Invoke-Gh($method, $path, $body) {
  $req = @{ Method = $method; Uri = "$Api$path"; Headers = $H; UseBasicParsing = $true }
  if ($body) { $req.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 6 -Compress)); $req.ContentType = 'application/json; charset=utf-8' }
  Invoke-RestMethod @req
}

$branch = (Invoke-Gh GET '' $null).default_branch
$head = (Invoke-Gh GET "/git/ref/heads/$branch" $null).object.sha
$baseTree = (Invoke-Gh GET "/git/commits/$head" $null).tree.sha
$remote = @{}
(Invoke-Gh GET "/git/trees/${baseTree}?recursive=1" $null).tree | Where-Object { $_.type -eq 'blob' } | ForEach-Object { $remote[$_.path] = $_.sha }

$changes = @()
foreach ($f in $files) {
  $path = $f.FullName.Substring($Root.Length + 1).Replace('\', '/')
  $bytes = [IO.File]::ReadAllBytes($f.FullName)
  $sha = Get-BlobSha $bytes
  if ($remote[$path] -ne $sha) { $changes += [pscustomobject]@{ path = $path; bytes = $bytes; state = $(if ($remote.ContainsKey($path)) { 'modifie' } else { 'nouveau' }) } }
}
"Depot $Repo, branche $branch : $($changes.Count) fichier(s) a envoyer"
$changes | ForEach-Object { "  {0,-8} {1}" -f $_.state, $_.path }
if ($DryRun -or -not $changes.Count) { return }

$tree = foreach ($c in $changes) {
  $blob = Invoke-Gh POST '/git/blobs' @{ content = [Convert]::ToBase64String($c.bytes); encoding = 'base64' }
  @{ path = $c.path; mode = '100644'; type = 'blob'; sha = $blob.sha }
}
$newTree = Invoke-Gh POST '/git/trees' @{ base_tree = $baseTree; tree = @($tree) }
$commit = Invoke-Gh POST '/git/commits' @{ message = $Message; tree = $newTree.sha; parents = @($head) }
Invoke-Gh PATCH "/git/refs/heads/$branch" @{ sha = $commit.sha } | Out-Null
"Commit $($commit.sha.Substring(0,7)) publie. GitHub Pages met en general 1 a 2 minutes a se mettre a jour."
