import * as React from "react";

/** true cuando la ventana está por debajo del punto de corte de escritorio (lg = 1024 px). */
export function useIsNarrow(maxWidth = 1023): boolean {
  const query = `(max-width: ${maxWidth}px)`;
  const [narrow, setNarrow] = React.useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false,
  );

  React.useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setNarrow(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);

  return narrow;
}
