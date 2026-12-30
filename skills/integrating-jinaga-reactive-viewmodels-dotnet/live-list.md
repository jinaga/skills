# `LiveList<TRow>`

The rows of a specification, and what a view should show while they arrive.
Copy it into the application. It needs `CommunityToolkit.Mvvm` and `Jinaga`.

```csharp
using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using Jinaga;

/// <summary>
/// Bind an element to each property, side by side. They are independent. Use the list on the UI
/// thread; the handlers it passes out may be called on any thread.
/// </summary>
public sealed partial class LiveList<TRow>(Action<Action> onUiThread) : ObservableObject, IDisposable
{
    private readonly TaskCompletionSource loaded = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private Func<Func<TRow, Action>, IObserver>? subscribe;
    private Attempt? current;
    // The attempt whose rows are on screen. A retry fills its own list until it has an answer.
    private Attempt? shown;
    private bool isLoading, isEmpty, hasLoaded, isRetrying;
    private Exception? failure;

    public ObservableCollection<TRow> Rows { get; } = [];

    /// <summary>Whether to show an indicator: there is nothing to show, and the replicator is being asked.</summary>
    public bool IsLoading { get => isLoading; private set => SetProperty(ref isLoading, value); }

    /// <summary>Whether to show the empty state: there is an answer, and it has no rows.</summary>
    public bool IsEmpty { get => isEmpty; private set => SetProperty(ref isEmpty, value); }

    /// <summary>
    /// Whether a load has completed, now or on an earlier visit. Until then the rows may be only
    /// some of them, so do not conclude anything from a row that is missing.
    /// </summary>
    public bool HasLoaded { get => hasLoaded; private set => SetProperty(ref hasLoaded, value); }

    /// <summary>Why the last attempt failed. A retry keeps it until that attempt ends.</summary>
    public Exception? Failure
    {
        get => failure;
        private set { if (SetProperty(ref failure, value)) OnPropertyChanged(nameof(HasFailed)); }
    }

    public bool IsRetrying { get => isRetrying; private set => SetProperty(ref isRetrying, value); }

    public bool HasFailed => Failure != null;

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
        _ = Run(current = new Attempt());
    }

    [RelayCommand]
    private void Retry()
    {
        if (Failure == null || IsRetrying || current == null) return;
        IsRetrying = true;
        current.Observer?.Stop();
        _ = Run(current = new Attempt());
    }

    public void Dispose()
    {
        current?.Observer?.Stop();
        current = null;
        loaded.TrySetResult();
    }

    private async Task Run(Attempt attempt)
    {
        Exception? error = null;
        try
        {
            attempt.Observer = subscribe!(row => Add(attempt, row));
            var loadedBefore = await attempt.Observer.Cached.ConfigureAwait(false);
            Post(attempt, () =>
            {
                HasLoaded |= loadedBefore;
                if (loadedBefore || attempt.Rows.Count > 0) Show(attempt);
                else IsLoading = shown == null && !IsRetrying;
            });
            await attempt.Observer.Loaded.ConfigureAwait(false);
        }
        catch (Exception ex)
        {
            error = ex;
        }
        Post(attempt, () =>
        {
            attempt.HasEnded = true;
            HasLoaded |= error == null;
            // After a failure, local rows are still worth showing. Having none is not an answer.
            if (error == null || attempt.Rows.Count > 0) Show(attempt);
            IsLoading = false;
            IsRetrying = false;
            Failure = error;
            loaded.TrySetResult();
        });
    }

    private Action Add(Attempt attempt, TRow row)
    {
        Post(attempt, () =>
        {
            attempt.Rows.Add(row);
            if (shown == attempt) Rows.Add(row);
            // The first attempt failed with nothing to show, and now there is something.
            else if (attempt.HasEnded) Show(attempt);
            IsEmpty = shown != null && Rows.Count == 0;
        });
        return () => Post(attempt, () =>
        {
            attempt.Rows.Remove(row);
            if (shown == attempt) Rows.Remove(row);
            IsEmpty = shown != null && Rows.Count == 0;
        });
    }

    private void Show(Attempt attempt)
    {
        if (shown != attempt)
        {
            shown = attempt;
            Rows.Clear();
            foreach (var row in attempt.Rows) Rows.Add(row);
        }
        IsLoading = false;
        IsEmpty = Rows.Count == 0;
    }

    // An attempt that was replaced or closed has nothing more to say.
    private void Post(Attempt attempt, Action action) => onUiThread(() =>
    {
        if (attempt == current) action();
    });

    private sealed class Attempt
    {
        public List<TRow> Rows { get; } = [];
        public IObserver? Observer { get; set; }
        public bool HasEnded { get; set; }
    }
}
```

`testing-jinaga-dotnet` shows how to test the sequence with a scripted
`IObserver`.
