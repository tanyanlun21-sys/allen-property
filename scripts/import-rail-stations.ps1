param(
  [Parameter(Mandatory=$true)][string]$RapidZip,
  [Parameter(Mandatory=$true)][string]$KtmbZip
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Read-GtfsCsv($archive, $filename) {
  $reader = [System.IO.StreamReader]::new($archive.GetEntry($filename).Open())
  try { return @($reader.ReadToEnd() | ConvertFrom-Csv) } finally { $reader.Dispose() }
}
function Display-StationName([string]$name) {
  $name = ($name.Trim() -split " - ")[0].Trim()
  $name = [System.Globalization.CultureInfo]::InvariantCulture.TextInfo.ToTitleCase($name.ToLowerInvariant())
  return ($name -creplace '\bKl\b','KL' -creplace '\bKlcc\b','KLCC' -creplace '\bKlia\b','KLIA' -creplace '\bKtm\b','KTM' -creplace '\bUitm\b','UiTM' -creplace '\bUpm\b','UPM' -creplace '\bUsj\b','USJ' -creplace '\bIoi\b','IOI' -creplace '\bMrt\b','MRT' -creplace '\bTrx\b','TRX')
}
$lines = @{
  AG = @("LRT", "Ampang Line"); KJ = @("LRT", "Kelana Jaya Line")
  SP = @("LRT", "Sri Petaling Line"); KG = @("MRT", "Kajang Line")
  PY = @("MRT", "Putrajaya Line"); MR = @("Monorail", "KL Monorail")
  SA = @("LRT", "Shah Alam Line"); BRT = @("BRT", "Sunway Line")
}
$stations = [System.Collections.Generic.List[object]]::new()
$archive = [System.IO.Compression.ZipFile]::OpenRead($RapidZip)
try {
  foreach ($stop in (Read-GtfsCsv $archive "stops.txt")) {
    if ($stop.stop_id -notmatch '^(BRT|AG|KJ|SP|KG|PY|MR|SA)\d') { continue }
    $prefix = $Matches[1]
    $stations.Add([ordered]@{
      id = "rapid-" + $stop.stop_id; code = $stop.stop_id
      name = Display-StationName $stop.stop_name
      lat = [double]$stop.stop_lat; lng = [double]$stop.stop_lon
      type = $lines[$prefix][0]; line = $lines[$prefix][1]; status = "listed"
    })
  }
} finally { $archive.Dispose() }
$archive = [System.IO.Compression.ZipFile]::OpenRead($KtmbZip)
try {
  $trips = @{}
  foreach ($trip in (Read-GtfsCsv $archive "trips.txt")) { $trips[$trip.trip_id] = $trip.route_id }
  $members = @{}
  foreach ($time in (Read-GtfsCsv $archive "stop_times.txt")) {
    $route = $trips[$time.trip_id]
    if ($route -notin @("KC05_KB18", "KA15_KD19")) { continue }
    $members[$route + ":" + $time.stop_id] = $true
  }
  foreach ($stop in (Read-GtfsCsv $archive "stops.txt")) {
    foreach ($route in @("KC05_KB18", "KA15_KD19")) {
      if (!$members.ContainsKey($route + ":" + $stop.stop_id)) { continue }
      $line = if ($route -eq "KC05_KB18") { "Batu Caves – Pulau Sebang Line" } else { "Tanjung Malim – Port Klang Line" }
      $stations.Add([ordered]@{
        id = "ktm-" + $route + "-" + $stop.stop_id; code = $stop.stop_id
        name = Display-StationName $stop.stop_name
        lat = [double]$stop.stop_lat; lng = [double]$stop.stop_lon
        type = "KTM"; line = $line; status = "listed"
      })
    }
  }
} finally { $archive.Dispose() }
# ERL station coordinates and the suspended Skypark terminus are not in these feeds.
$erlStops = @(
  @("KL Sentral",3.134167,101.686111),
  @("Bandar Tasik Selatan",3.076229,101.711119),
  @("Putrajaya Sentral",2.931528,101.670944),
  @("Salak Tinggi",2.825722,101.713389),
  @("KLIA T1",2.755,101.7049),
  @("KLIA T2",2.74306,101.68917)
)
for ($i = 0; $i -lt $erlStops.Count; $i++) {
  foreach ($line in @("KLIA Transit", "KLIA Ekspres")) {
    if ($line -eq "KLIA Ekspres" -and $i -notin @(0,4,5)) { continue }
    $stations.Add([ordered]@{
      id = "erl-" + ($line -replace ' ','-') + "-" + $i; code = ""
      name = $erlStops[$i][0]; lat = $erlStops[$i][1]; lng = $erlStops[$i][2]
      type = "ERL"; line = $line; status = "listed"
    })
  }
}
foreach ($stop in @(@("KL Sentral",3.134167,101.686111), @("Subang Jaya",3.084554,101.587373), @("Terminal Skypark",3.13429,101.55544))) {
  $stations.Add([ordered]@{
    id = "skypark-" + ($stop[0] -replace ' ','-'); code = ""; name = $stop[0]
    lat = $stop[1]; lng = $stop[2]; type = "KTM"; line = "Terminal Skypark Line"; status = "suspended"
  })
}
$output = Join-Path $PSScriptRoot "../lib/data/klang-valley-rail.json"
New-Item -ItemType Directory -Force -Path (Split-Path $output) | Out-Null
$json = ConvertTo-Json -InputObject @($stations.ToArray()) -Depth 5 -Compress
[System.IO.File]::WriteAllText($output, $json, [System.Text.UTF8Encoding]::new($false))
Write-Output ("Wrote " + $stations.Count + " station entries to " + $output)
