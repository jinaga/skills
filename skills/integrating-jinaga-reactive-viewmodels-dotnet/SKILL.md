---
name: integrating-jinaga-reactive-viewmodels-dotnet
description: >
  Use when building a .NET screen or view model (MAUI, WPF, Avalonia) over a
  Jinaga.NET specification — populating a bound collection from
  `j.Subscribe()` or `j.Watch()`, deciding when to show a loading indicator,
  an empty state or an error, making a screen work offline, removing a
  flicker, or working through the design-first modeling workflow before
  implementing a screen.
---

# Integrating Jinaga into .NET reactive view models

Jinaga is local-first. An observer reads the facts on this device, delivers
them, and only then asks the replicator. The view model's job is to show
that sequence honestly: what is here appears at once, and the user is told
about the network only when it matters. The examples use
CommunityToolkit.Mvvm; any binding layer works the same way. Follow the one
that the application already has. [With Assisticant](#with-assisticant) shows
the differences for that one.

## Four independent things to show

Put each list behind a class that turns the observer into bindable
properties. [live-list.md](live-list.md) has a complete one to copy.

| What is known | `Rows` | `IsLoading` | `IsEmpty` | `Failure` |
|---|---|---|---|---|
| Nothing yet: reading this device | | | | |
| Never loaded here, asking the replicator | | true | | |
| Rows, from this device or the replicator | shown | | | |
| Loaded, and there are none | | | true | |
| The load failed | shown, if any | | | shown |

**The first row is blank on purpose.** The local read takes milliseconds, so
an indicator there is a flash before rows that were present all along.

Two members of `IObserver` drive the table, and both are `Task` properties,
not methods:

- **`Cached`** completes when the rows on this device have been delivered.
  Its value is `true` if this specification and given have been loaded here
  before. Then the rows are an answer, even if there are none. `false` means
  that any rows are only what other specifications happened to bring.
- **`Loaded`** completes when the replicator has sent everything this user
  may read, and faults if it could not be asked. A user who has not been
  given access yet sees the empty state, and rows arrive if access is
  granted.

```csharp
public sealed partial class TaskListViewModel : ObservableObject, IDisposable
{
    public LiveList<TaskRow> Tasks { get; }

    public TaskListViewModel(JinagaClient j, Project project, Action<Action> onUiThread)
    {
        Tasks = new LiveList<TaskRow>(onUiThread);
        Tasks.Start(add => j.Subscribe(TaskSpecifications.Cards, project,
            (TaskCard card) => add(new TaskRow(card, onUiThread))));
    }

    public void Dispose() => Tasks.Dispose();
}
```

Bind one element to each property, side by side:

```xml
<ActivityIndicator IsRunning="{Binding Tasks.IsLoading}" IsVisible="{Binding Tasks.IsLoading}" />
<Label Text="No tasks yet. Add the first one." IsVisible="{Binding Tasks.IsEmpty}" />
<HorizontalStackLayout IsVisible="{Binding Tasks.HasFailed}">
    <Label Text="The latest tasks could not be loaded." />
    <Button Text="Try again" Command="{Binding Tasks.RetryCommand}" />
</HorizontalStackLayout>
<CollectionView ItemsSource="{Binding Tasks.Rows}" />
```

## Habits from request-based clients are wrong here

```csharp
// Wrong: every visit starts with an indicator, even when the rows are here.
public bool IsLoading { get; private set; } = true;

// Wrong: shows nothing until the network answers, and nothing at all offline.
await observer.Loaded;
foreach (var row in buffer) Rows.Add(row);

// Wrong: says "no tasks" before anybody has looked.
public bool IsEmpty => Rows.Count == 0;
```

- **Don't use `CollectionView.EmptyView` or `BindableLayout.EmptyView`.** It
  appears whenever there are no rows, including before there is an answer.
  Bind a sibling element to `IsEmpty`.
- **Don't replace rows with an error.** A failed refresh leaves the rows as
  good as they were. Show the failure beside them.
- **Don't show the indicator for a refresh or a retry.** There is already
  something on screen. Put the progress of a retry on its own button.
- **Don't fill a gap with a placeholder.** A row can arrive a moment before
  its title. Leave the title blank until it does; "Untitled" is a claim.
- **Don't let an indicator move the layout.** Give it space of its own, or
  lay it over the content.

## Conclude from absence only when the list has loaded

Rows on this device are enough to show, but before a load has completed they
may be only some of them. "Not a member yet, so offer to add them" is a
conclusion from a missing row, so gate it on `HasLoaded`:

```csharp
PeopleToAdd = Members.HasLoaded ? everyone.Except(Members.Rows) : [];
```

The same goes for redirecting on an empty list, or creating a default when
none is found.

## `Subscribe` for a screen, `Watch` for a snapshot

Both deliver local rows first, and both show facts saved on this device as
they happen. They differ in what comes from everybody else:

- **`j.Subscribe`** holds the feed open, so other people's changes appear.
  Use it for what is on screen.
- **`j.Watch`** asks the replicator once. Call `observer.Refresh()` to ask
  again, as for pull-to-refresh.

Always stop the observer when the screen closes. One that is never stopped
keeps its feed, and everything its handler refers to, for the life of the
`JinagaClient`.

Each held feed is an HTTP connection. The native handler on iOS and Mac
Catalyst allows six to a server, which a screen with a few lists uses up, and
later requests then wait. Set
`<UseNativeHttpHandler>false</UseNativeHttpHandler>` in the MAUI project, and
prefer one specification for the screen over several.

## Writes are local, too

Saving a fact *is* the update. The fact reaches every observer on this
device, and the client sends it when it can:

```csharp
[RelayCommand]
private Task Rename(string value) =>
    j.Fact(new TaskTitle(task, value, [.. currentTitles]));
```

- Don't add the row to the collection yourself. The observer does it, and a
  second copy has to be reconciled.
- Don't show an indicator while saving, or disable the screen when offline.
- Don't check the network before a write. To tell the user that work is
  waiting to be sent, show `QueueLength` from `j.OnStatusChanged`.

## Keep the facts between runs

A client made with `JinagaClient.Create` holds its facts in memory, so each
start loads everything again. An app that people reopen uses the SQLite store
(`Jinaga.Store.SQLite`), which also keeps unsent facts until they are sent:

```csharp
var j = JinagaSQLiteClient.Create(options =>
{
    options.SQLitePath = Path.Combine(FileSystem.AppDataDirectory, "tasks.db");
    options.HttpEndpoint = new Uri(settings.ReplicatorUrl);
});
```

Make one client for the app, not one for each screen. Remember who signed in,
so that the first screen can open before the network answers.

## Changes inside a row

An observer calls back once per row. A collection projected as
`IEnumerable<T>` holds what existed when the row was added, and does not
change afterward. For a row whose contents change while it is displayed,
project the collection as `IObservableCollection<T>` (wrapped in
`facts.Observable(...)`, per `authoring-jinaga-specifications-dotnet`) and
follow it when the row arrives:

```csharp
public sealed partial class TaskRow : ObservableObject
{
    private readonly ObservableCollection<string> titles = [];

    public TaskRow(TaskCard card, Action<Action> onUiThread)
    {
        titles.CollectionChanged += (_, _) => OnPropertyChanged(nameof(Title));
        card.titles.OnAdded((TaskTitle title) =>
        {
            onUiThread(() => titles.Add(title.value));
            return () => onUiThread(() => titles.Remove(title.value));
        });
    }

    // Blank until a title arrives. Two at once are concurrent edits.
    public string Title => string.Join(" / ", titles.Order());
}
```

The same applies to a row's status when status is the existence of decision
facts (a completion, a departure): project those decisions as observable
collections, and the row updates when one arrives.

Derive everything else. Sort, filter and count in a computed property over
`Rows`, not in a second collection kept up to date by hand.

## With Assisticant

Assisticant discovers what each property depends on, so a row needs no
`OnPropertyChanged`, and conclusions drawn from several lists stay current by
themselves. Its rules are in `assisticant-view-models`. Copy the `LiveList` in
[live-list-assisticant.md](live-list-assisticant.md); the table and the XAML
above don't change.

```csharp
[NotifyPropertyChanged]
public sealed partial class TaskRow
{
    private readonly ObservableList<string> titles = [];

    public TaskRow(TaskCard card, Action<Action> onUiThread)
    {
        card.titles.OnAdded((TaskTitle title) =>
        {
            onUiThread(() => titles.Add(title.value));
            return () => onUiThread(() => titles.Remove(title.value));
        });
    }

    [Computed] private string ComputeTitle() => string.Join(" / ", titles.Order());
}
```

In the view model, sort, filter and conclude in `[Computed]` methods, and write
facts in `[Command]` methods:

```csharp
[Computed] private IEnumerable<TaskRow> ComputeSortedTasks() => Tasks.Rows.OrderBy(row => row.Title);

[Computed] private IEnumerable<Person> ComputePeopleToAdd() =>
    Members.HasLoaded ? everyone.Except(Members.Rows) : [];

[Command] private Task AddMember(Person person) =>
    j.Fact(new Member(project, person.User));
```

A command that saves a fact finishes quickly, because the fact is saved on this
device. Don't bind an indicator to its `IsRunning`. Do that, and offer a cancel
button, for work that has to wait for the network, such as sending a file.

## Handlers are quick, and touch the UI on its thread

A handler can be called on a background thread, so dispatch both the add and
the remove. In MAUI, pass `MainThread.BeginInvokeOnMainThread` as the
`onUiThread` above.

A handler changes state and returns. Start longer work, such as a download,
without awaiting it there.

## Design-first: model, visualize, then implement

Before writing the view model — or the fact types, if the model is still in
flux — sketch the fact graph and confirm its shape against a couple of real
examples *before* wiring it into a view model and a XAML binding. A wrong
cardinality or a missing existential filter is much cheaper to notice at
this stage than after it's live in a screen. Two ways to do the "sketch
and confirm" part, combinable:

- **Diagram it** — draw the fact-type graph and a sample instance graph by
  hand, per `diagramming-historical-models`'s notation. For a model with
  many fact types, `Jinaga.Notebooks.Dot` generates the same notation from
  code: `Dot.Renderer.RenderTypes(typeof(...))` for fact types and
  `j.RenderFacts(...)` for instances, piped through `dot -Tsvg`.
- **Prove it with a test** — write a scratch `JinagaTest`-based test (per
  `testing-jinaga-dotnet`) that saves a couple of example facts and queries
  them back through the specification. This is the same "does the shape
  actually behave the way I think it does" check as the diagram, aimed at
  behavior instead of structure — cheap, disposable, and doesn't depend on
  any tooling beyond what's already needed to test the real thing.

Only once the shape is confirmed, copy the finished fact types and
specifications into the actual project and keep the test (or write a
proper one) rather than discarding it.
