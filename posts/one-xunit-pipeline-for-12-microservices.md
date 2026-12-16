In a platform split across **12 .NET microservices**, drift happens quietly. One service runs tests on every pull request, another skips them, and a third uses slightly different build flags.

On **Baton**, we wanted every service to share the exact same quality gate without maintaining 12 copies of the same CI YAML file.

## One Shared Template

Instead of duplicating pipeline steps per repository, I extracted the restore, build, and `xUnit` + `Moq` test execution into **one shared YAML template** and wired all 12 service pipelines to reference it.

```yaml
stages:
  - template: templates/dotnet-test-stage.yml
    parameters:
      buildConfiguration: Release
```

## Why It Pays Off

- **Zero copy-paste maintenance:** updating a .NET SDK version or test rule happens in one place.
- **Consistent feedback:** every PR across all 12 services gets the same automated verification before merge.
- **Confidence to refactor:** paired with shared pagination, filtering, and Slack logging packages, teams can ship changes across service boundaries safely.
