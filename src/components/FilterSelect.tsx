/** A register filter: a labelled select whose empty option means no filter. */
export function FilterSelect({ name, labelText, value, options }: { name: string; labelText: string; value: string | undefined; options: (readonly [string, string] | string[])[] }) {
  return (
    <div>
      <label className="label" htmlFor={`f-${name}`}>
        {labelText}
      </label>
      <select id={`f-${name}`} name={name} defaultValue={value ?? ""} className="input">
        <option value="">Any</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}
