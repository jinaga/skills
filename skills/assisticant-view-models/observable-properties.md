# Observable Properties

An observable property is state that something sets. Declare it with
`[Observable]`:

```csharp
using Assisticant.Fields;

public partial class PersonViewModel
{
    [Observable] public partial string FirstName { get; set; }
    [Observable] public partial string? Nickname { get; set; }
    [Observable] public partial DateTime? BirthDate { get; set; }
}
```

- **The property and the class are `partial`**, and the property is a bare
  `{ get; set; }`: no body, and no initial value.
- **`private set` is not supported.** If only the class may set the value, keep
  an `Observable<T>` field, as below, and expose a read-only property.
- **Set initial values** in an object initializer, or in the constructor from
  its parameters. A property that is never set has the type's default, so a
  non-nullable `string` starts out `null`.
- **Setting a property affects everything computed from it.** Never call
  anything to say that it changed.

A model that other view models read uses `[Observable]` in the same way. A
view model computes from the model instead of copying its values.

## Writing the field yourself

Use an `Observable<T>` field for a private setter, for state that isn't a
property, or in a project whose compiler is older than C# 13:

```csharp
private readonly Observable<bool> isSaved = new();
[Computed] private bool ComputeIsSaved() => isSaved.Value;
```

The rest of this page is the full form, for a view model that WPF's proxy
wraps.

```csharp
public class PersonViewModel
{
    private Observable<string> firstName = new Observable<string>();
    private Observable<string> lastName = new Observable<string>();

    public string FirstName
    {
        get => firstName;
        set => firstName.Value = value;
    }

    public string LastName
    {
        get => lastName;
        set => lastName.Value = value;
    }
}
```

## Key Points

1. **Declare as private field**: `Observable<T>` should be a private field
2. **Initialize immediately**: Always initialize to `new Observable<T>()` to avoid null reference exceptions
3. **Expose as raw type**: Property getter returns the Observable (automatically converts), setter assigns to `.Value`
4. **Initial values**: Pass initial value to constructor: `new Observable<string>("Default")`

## Common Types

### String Properties

```csharp
private Observable<string> name = new Observable<string>();

public string Name
{
    get => name;
    set => name.Value = value;
}
```

### Numeric Properties

```csharp
private Observable<int> age = new Observable<int>();
private Observable<decimal> price = new Observable<decimal>();

public int Age
{
    get => age;
    set => age.Value = value;
}

public decimal Price
{
    get => price;
    set => price.Value = value;
}
```

### Object Properties

```csharp
private Observable<Person> spouse = new Observable<Person>();

public Person Spouse
{
    get => spouse;
    set => spouse.Value = value;
}
```

### Nullable Properties

```csharp
private Observable<DateTime?> birthDate = new Observable<DateTime?>();

public DateTime? BirthDate
{
    get => birthDate;
    set => birthDate.Value = value;
}
```

## Default Values

Provide initial values in the constructor:

```csharp
private Observable<string> searchTerm = new Observable<string>("");

public string SearchTerm
{
    get => searchTerm;
    set => searchTerm.Value = value;
}
```

## VS Code Snippet

Use the "obs" snippet to quickly insert an observable property.
