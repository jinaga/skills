# Commands

`[Command]` turns a method into a command property for a button. The property's
name is the method's name plus `Command`, or the one given to the attribute:
`[Command("SendCommand")]`.

```csharp
[Command] private void ClearSelection() => Selected = null;
private bool CanClearSelection => Selected != null;
```

```xml
<Button Text="Clear" Command="{Binding ClearSelectionCommand}" />
```

## Enabling and disabling

The condition is a `bool` property, or a `bool` method without parameters,
named `Can` plus the method's name, on the same class. It needs no attribute.
The button follows whatever the condition reads, so never raise
`CanExecuteChanged`.

A `Can` member of another type, or with a parameter, is not used. The warning
`ASSISTICANT305` says so. One that is inherited from a base class is not found,
and there is no warning.

## Asynchronous commands

Return `Task`, never `async void`:

```csharp
[Command] private async Task Save() { ... }
[Computed] private string ComputeSaveText() => SaveCommand.IsRunning ? "Saving" : "Save";
```

- **The command is disabled while it runs.** Don't add an `isBusy` field.
- **`SaveCommand.IsRunning` is observable.** Read it in a `[Computed]` method, or
  bind to it: `IsVisible="{Binding SaveCommand.IsRunning}"`.
- **Catch what the user should see inside the method**, and put it in an
  `[Observable]` property. An exception that escapes a click is raised on the
  UI thread, which usually ends the application.
- **Don't use `ConfigureAwait(false)`** in the method. What follows has to
  change observables on the UI thread.
- `await SaveCommand.ExecuteAsync()` runs it from a test or another method, and
  reports the exception to that caller. It fails if the command is already
  running.

`[Computed]` methods can't be asynchronous. Load with a command or a method,
store the result in an `[Observable]` property, and compute from that.

## Parameters

The view's `CommandParameter` becomes the method's parameter:

```csharp
[Command] private async Task Invite(string userName) { ... }
```

```xml
<Button Text="Invite" Command="{Binding InviteCommand}" CommandParameter="{Binding Text, Source={x:Reference UserName}}" />
```

A command takes one parameter from the view at most. It is disabled while the
view passes the wrong type, or `null` for a value type.

The condition can't use the parameter. When each row of a list decides for
itself, put the command on the row's view model, where the row is `this`.

## A cancel button

End the parameters with a `CancellationToken`:

```csharp
[Command] private async Task Upload(string path, CancellationToken cancel)
{
    await using var file = File.OpenRead(path);
    await service.Upload(file, cancel);
}
```

This generates `UploadCommand`, whose `ExecuteAsync` takes only the path, and
`CancelUploadCommand`, which is enabled only while there is something to cancel:

```xml
<Button Text="Cancel" Command="{Binding CancelUploadCommand}" />
```

- **`UploadCommand.IsRunning` stays true until the method returns.** Pass the
  token to everything that waits.
- **A canceled click ends quietly.** Don't catch `OperationCanceledException` as
  though the user had asked for it: `HttpClient` throws one for a timeout, too.
  In a general `catch`, exclude only a real cancellation:

  ```csharp
  catch (Exception ex) when (!cancel.IsCancellationRequested)
  {
      Error = ex.Message;
  }
  ```

- **Canceling undoes nothing** that has already been saved or sent.

To stop everything when a screen closes, give the view model its own
`CancellationTokenSource`, cancel it in `Dispose`, and use its token in the
methods. Catch the cancellation there, because the command only ignores its own.
Don't count on cancellation when the application exits: the process may end
without warning. Save work that has to survive, and resume it.
