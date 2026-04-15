$taskName = "Content OS Weekly Sync"
$projectPath = Split-Path -Parent $PSScriptRoot
$npmPath = (Get-Command npm.cmd).Source
$action = New-ScheduledTaskAction -Execute $npmPath -Argument "run sync:run" -WorkingDirectory $projectPath
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday -At 9:00AM
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable

Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "Weekly Content OS sync for Instagram and TikTok." `
  -Force

Write-Host "Scheduled task '$taskName' created."
