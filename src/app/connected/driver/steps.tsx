const names = ["Account", "Email", "Documents", "Approval"];

export function Steps({ current }: { current: number }) {
  return (
    <ol className="nj-steps" aria-label="Sign-up progress">
      {names.map((name, i) => (
        <li key={name} className={i < current ? "done" : ""} aria-current={i === current ? "step" : undefined}>
          {name}
        </li>
      ))}
    </ol>
  );
}
