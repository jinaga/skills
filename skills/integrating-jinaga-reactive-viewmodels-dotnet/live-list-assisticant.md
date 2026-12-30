# `LiveList<TRow>` with Assisticant

The same list as [live-list.md](live-list.md), with the same properties, for an
application whose view models use Assisticant. Everything the view shows is
computed from the attempts, so there is no order of assignments to get right.
Copy it into the application. It needs `Assisticant`,
`Assisticant.SourceGenerators` and `Jinaga`.

```csharp
using Assisticant.Collections;
using Assisticant.Fields;
using Jinaga;

/// <summary>
/// Bind an element to each property, side by side. They are independent. Use the list on the UI
/// thread; the handlers it passes out may be called on any thread.
/// </summary>
[NotifyPropertyChanged]
public sealed partial class LiveList<TRow>(Action<Action> onUiThread) : IDisposable
{
    private readonly TaskCompletionSource loaded = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Observable<Attempt?> current = new();
    // What a retry leaves on the screen until it has an answer of its own.
    private readonly Observable<Attempt?> previous = new();
    private Func<Func<TRow, Action>, IObserver>? subscribe;
    private bool isClosed;

    private Attempt? Shown => current.Value is { HasAnswer: true } ? current.Value : previous.Value;

    [Computed] private IEnumerable<TRow> ComputeRows() => Shown?.Rows ?? [];

    /// <summary>Whether to show an indicator: there is nothing to show, and the replicator is being asked.</summary>
    [Computed] private bool ComputeIsLoading() =>
        Shown == null && !IsRetrying && current.Value is { HasRead: true, HasEnded: false };

    /// <summary>Whether to show the empty state: there is an answer, and it has no rows.</summary>
    [Computed] private bool ComputeIsEmpty() => Shown is { Rows.Count: 0 };

    /// <summary>
    /// Whether a load has completed, now or on an earlier visit. Until then the rows may be only
    /// some of them, so do not conclude anything from a row that is missing.
    /// </summary>
    [Computed] private bool ComputeHasLoaded() => current.Value is { HasLoaded: true };

    /// <summary>Why the last attempt failed. A retry keeps it until that attempt ends.</summary>
    [Computed] private Exception? ComputeFailure() => current.Value?.Failure;
    [Computed] private bool ComputeHasFailed() => Failure != null;
    [Computed] private bool ComputeIsRetrying() => current.Value is { IsRetry: true, HasEnded: false };

    /// <summary>Completes when the first attempt ends, whether or not it succeeds. For tests.</summary>
    public Task Loaded => loaded.Task;

    /// <param name="subscribe">
    /// Starts an observer. It is given a function that adds a row and returns the function that
    /// removes it, which is what a Jinaga handler returns.
    /// </param>
    public void Start(Func<Func<TRow, Action>, IObserver> subscribe)
    {
        if (this.subscribe != null) throw new InvalidOperationException("The list has already started.");
        this.subscribe = subscribe;
        Begin(new Attempt());
    }

    [Command] private void Retry()
    {
        if (isClosed || current.Value is not { HasEnded: true, Failure: not null } failed) return;
        failed.Observer?.Stop();
        previous.Value = Shown;
        Begin(new Attempt { IsRetry = true, WasLoaded = failed.HasLoaded, Failure = failed.Failure });
    }

    public void Dispose()
    {
        isClosed = true;
        current.Value?.Observer?.Stop();
        loaded.TrySetResult();
    }

    private void Begin(Attempt attempt)
    {
        current.Value = attempt;
        _ = Run(attempt);
    }

    private async Task Run(Attempt attempt)
    {
        Exception? failure = null;
        try
        {
            attempt.Observer = subscribe!(row => Add(attempt, row));
            var isCached = await attempt.Observer.Cached.ConfigureAwait(false);
            Post(attempt, () => { attempt.IsCached = isCached; attempt.HasRead = true; });
            await attempt.Observer.Loaded.ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            failure = ex;
        }
        Post(attempt, () =>
        {
            attempt.Failure = failure;
            attempt.HasEnded = true;
            loaded.TrySetResult();
        });
    }

    private Action Add(Attempt attempt, TRow row)
    {
        Post(attempt, () => attempt.Rows.Add(row));
        return () => Post(attempt, () => attempt.Rows.Remove(row));
    }

    // An attempt that was replaced or closed has nothing more to say.
    private void Post(Attempt attempt, Action action) => onUiThread(() =>
    {
        if (!isClosed && attempt == current.Value) action();
    });

    private sealed partial class Attempt
    {
        public ObservableList<TRow> Rows { get; } = [];
        public IObserver? Observer { get; set; }
        public bool IsRetry { get; init; }
        /// <summary>An earlier attempt found that the list had been loaded.</summary>
        public bool WasLoaded { get; init; }

        [Observable] public partial bool IsCached { get; set; }
        [Observable] public partial bool HasRead { get; set; }
        [Observable] public partial bool HasEnded { get; set; }
        [Observable] public partial Exception? Failure { get; set; }

        private bool Succeeded => HasEnded && Failure == null;
        public bool HasLoaded => WasLoaded || IsCached || Succeeded;
        // After a failure, local rows are still worth showing. Having none is not an answer.
        public bool HasAnswer => IsCached || Succeeded || ((HasRead || HasEnded) && Rows.Count > 0);
    }
}
```

The scripted `IObserver` in `testing-jinaga-dotnet` tests this one in the same
way. Read the properties after each step. They are always up to date, so the test
needs no `UpdateScheduler`.
