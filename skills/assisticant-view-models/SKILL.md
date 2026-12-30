---
name: assisticant-view-models
description: Use when writing or editing an Assisticant view model for .NET MAUI, WPF, or another XAML UI — declaring `[Observable]` state, `[Computed]` properties and collections, `[Command]` methods (including async commands, command parameters and cancel buttons), or using `Observable<T>`, `ObservableList<T>`, validation and `ViewModelLocatorBase` directly.
---

# Assisticant view models

Assisticant discovers what a property depends on by watching what it reads.
Nothing lists dependencies, and nothing raises a change by hand. Declare
state, derive everything else from it, and let the source generators write
the binding code.

```bash
dotnet add package Assisticant
dotnet add package Assisticant.SourceGenerators
```

Keep the two packages on versions that were released together. `[Observable]`
uses partial properties, so a project that targets .NET 8 also needs
`<LangVersion>13</LangVersion>` or later, and the .NET 9 SDK or later.

## The shape of a view model

```csharp
using Assisticant.Collections;
using Assisticant.Fields;

[NotifyPropertyChanged]
public sealed partial class TeamViewModel(ITeamService service)
{
    private readonly ObservableList<string> members = [];

    [Observable] public partial string? NewMember { get; set; }
    [Observable] public partial string? Error { get; set; }

    [Computed] private IEnumerable<string> ComputeMembers() => members.Order();
    [Computed] private string ComputeTitle() => $"Team ({members.Count})";

    [Command] private async Task Invite()
    {
        Error = null;
        try
        {
            var name = NewMember!.Trim();
            await service.Invite(name);
            members.Add(name);
            NewMember = "";
        }
        catch (Exception ex)
        {
            Error = ex.Message;
        }
    }
    private bool CanInvite => !string.IsNullOrWhiteSpace(NewMember);
}
```

This generates `Members`, `Title` and `InviteCommand`. The button enables
itself as the user types, and disables itself while the invitation is sent.

| You need | Write | Details |
|---|---|---|
| State that something sets | `[Observable]` partial property | [observable-properties.md](observable-properties.md) |
| A value derived from other state | `[Computed]` method | [computed-properties.md](computed-properties.md) |
| A list of state | `ObservableList<T>` field | [collections.md](collections.md) |
| A derived list for the view | `[Computed]` method returning `IEnumerable<T>` | [collections.md](collections.md) |
| A button | `[Command]` method returning `void` or `Task` | [commands.md](commands.md) |
| Live updates to a XAML `{Binding}` | `[NotifyPropertyChanged]` on the class | below |

## Rules

- **Declare the class `partial`**, and every class it is nested in.
- **Never copy derived state into a field** or refresh it from a setter or an
  event. If it can be computed, it is `[Computed]`.
- **Change observables on the UI thread only.** An `Observable<T>` tells its
  dependents before it stores the new value, so a reader on another thread
  can keep the old one.
- **Don't add another MVVM toolkit's attributes** to the same class.
  `[ObservableProperty]`, `[RelayCommand]` and `[NotifyPropertyChangedFor]`
  have no part here.

## Start-up on .NET MAUI

Tell Assisticant how to reach the UI thread, once, before the first page:

```csharp
Assisticant.UpdateScheduler.Initialize(action =>
    Application.Current!.Dispatcher.DispatchDelayed(TimeSpan.Zero, action));
```

It must queue. `MainThread.BeginInvokeOnMainThread` runs the action at once
when it is already on the main thread, which is before the new value has been
stored, so the view reads the old one. Without this call no binding updates.

## WPF

`ForView.Wrap` and `ViewModelLocatorBase` put a proxy around a plain view
model. The proxy supplies change notification, commands and list updates for
ordinary properties and methods, and sets up the UI thread. There:

- `[Observable]` still saves writing the field and the property.
- Leave out `[NotifyPropertyChanged]`. The proxy notifies the view, and it
  passes over a nested view model that does so itself, whose ordinary
  properties then stop updating.
- [viewmodel-locator.md](viewmodel-locator.md) and
  [validation.md](validation.md) apply to WPF only.

MAUI has no proxy. An ordinary `public string FullName => ...` shows its first
value there and never changes.

## Testing

Create the view model, change it, and read its properties. A computed property
is up to date whenever it is read, so a test needs no UI thread and no
`UpdateScheduler`. Await `ExecuteAsync` on an asynchronous command:

```csharp
viewModel.NewMember = "Ben";
Assert.True(viewModel.InviteCommand.CanExecute(null));
await viewModel.InviteCommand.ExecuteAsync();
Assert.Equal(["Ben"], viewModel.Members);
```

Only a test of the notifications themselves needs the scheduler. Give
`UpdateScheduler.Initialize` a queue that the test empties. Only the first call
in a process counts, so share one queue between all tests.

## With Jinaga

`integrating-jinaga-reactive-viewmodels-dotnet` covers what to show while an
observer's rows arrive, and has a
[`LiveList<TRow>`](../integrating-jinaga-reactive-viewmodels-dotnet/live-list-assisticant.md)
written with these attributes.
