/** Loading placeholders shaped like what will appear, so nothing jumps when the data arrives. */
export function BoardSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading launches" className="stack-xs" role="status">
      {[0, 1, 2].map((i) => (
        <div key={i} style={{ display: "grid", gridTemplateColumns: "2fr 2fr 1fr 1fr", gap: 16, padding: "12px 0", borderBottom: "1px solid var(--hair)" }}>
          <span className="skel" style={{ height: 16, width: "60%" }} />
          <span className="skel" style={{ height: 16 }} />
          <span className="skel" style={{ height: 16 }} />
          <span className="skel" style={{ height: 16 }} />
        </div>
      ))}
    </div>
  );
}

export function ScreenSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading launch" role="status" className="screen">
      <div className="s-head stack-xs"><span className="skel" style={{ height: 40, width: 280 }} /><span className="skel" style={{ height: 16, width: 200 }} /></div>
      <div className="s-main stack-s"><span className="skel" style={{ height: 64 }} /><span className="skel" style={{ height: 240 }} /></div>
      <div className="s-side"><span className="skel" style={{ height: 360 }} /></div>
    </div>
  );
}

export function BlockSkeleton({ height = 160, label }: { height?: number; label: string }) {
  return <span className="skel" role="status" aria-busy="true" aria-label={label} style={{ height }} />;
}
