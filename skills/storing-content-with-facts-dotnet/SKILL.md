---
name: storing-content-with-facts-dotnet
description: >
  Use when a Jinaga.NET app stores or shows an image, attachment, document
  or any other file — modeling the fact that names it, declaring content
  rules, uploading and reading the bytes, or showing a file's progress and
  refusals on screen.
---

# Storing files with facts in .NET

A fact stays small. It names a file by its content hash, and the replicator
keeps the bytes. Whoever may read the fact may read the file, so there is no
second set of permissions to maintain.

## Name the file by its hash

```csharp
[FactType("TaskTracker.Task.Attachment")]
public record TaskAttachment(Task task, string contentHash, string mediaType, DateTime createdAt);
```

Never put bytes, Base64, or a storage URL in a field.

## Declare the content rule with the others

In `JinagaConfig` (`authoring-authorization-distribution-dotnet`), beside the
fact's authorization and distribution rules:

```csharp
public const long MaxAttachmentBytes = 10 * 1024 * 1024;

public static string Content() => ContentRules.Describe(Content);

public static ContentRules Content(ContentRules r) => r
    .Type<TaskAttachment>(
        attachment => attachment.contentHash, MaxAttachmentBytes,
        attachment => attachment.mediaType, "image/jpeg", "image/png");
```

Set `options.Content = JinagaConfig.Content` on the client. Without it,
`UploadContent` and `ReadContent` throw `InvalidOperationException`.
`dotnet jinaga print policy <assembly>` writes the content rules into the
replicator's policy file along with the rest.

## Save the fact, then upload

```csharp
using var file = File.OpenRead(path);
var hash = await ContentHash.ComputeAsync(file);
var attachment = await j.Fact(new TaskAttachment(task, hash, mediaType, DateTime.UtcNow));

file.Position = 0;
await j.UploadContent(attachment, file);
```

- **Check the size and type before saving the fact.** A fact cannot be taken
  back, and one whose file the replicator refuses names nothing. Read the
  type from the file's first bytes, not from its extension.
- **Pass a stream that can seek.** The client sends it again after a dropped
  connection. The stream is yours: dispose it when the upload completes.
- **Don't upload in an observer's handler.** A handler changes state and
  returns. Upload from the command that saved the fact.

## Read with a specification that proves access

```csharp
var result = await j.ReadContent(TaskSpecifications.Attachments, task, attachment);
using var content = result.Content;
using var copy = new MemoryStream();
await content.CopyToAsync(copy);
```

The specification leads from a fact the user holds to the one that names the
file, and it must be one the distribution rules share. Read to the end: that
is what checks the bytes against the hash.

A refusal throws `ContentRefusedException` (`Jinaga.Http`). Its `Code` says
what to show:

- **`not_uploaded`**: the fact arrived before its file did. Say so, and try
  again after a delay.
- **`forbidden`**: this user may not read it. Trying again will not help.

## Show files local-first

- **Show your own file at once.** The bytes are already here, so put them on
  screen when the fact is saved, with the upload's progress over them.
- **Read each file once.** Content named by its hash never changes, so keep
  it on the device by `contentHash` and look there first. Show an indicator
  only when it has to be read from the replicator.
- **Keep that cache separate for each user.** The replicator decides who may
  read a file. A shared cache would answer for it.
- **Keep the bytes until the upload succeeds.** Nobody else has them. Offer a
  retry on the file itself, and leave the rest of the list alone.
