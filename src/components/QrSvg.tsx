import * as React from "react";
import qrcode from "qrcode-generator";

/** Matriz de módulos del QR (true = módulo oscuro). Corrección de errores M. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const rows: boolean[][] = [];
  for (let r = 0; r < count; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < count; c++) row.push(qr.isDark(r, c));
    rows.push(row);
  }
  return rows;
}

const QUIET = 2;

/** QR en SVG con fondo blanco y margen de 2 módulos (contraste para la cámara). */
export function QrSvg({
  text,
  size = 208,
  className,
}: {
  text: string;
  size?: number;
  className?: string;
}): React.ReactElement {
  const { d, total } = React.useMemo(() => {
    const matrix = qrMatrix(text);
    let path = "";
    for (let r = 0; r < matrix.length; r++) {
      for (let c = 0; c < matrix[r].length; c++) {
        if (matrix[r][c]) path += `M${c + QUIET} ${r + QUIET}h1v1h-1z`;
      }
    }
    return { d: path, total: matrix.length + QUIET * 2 };
  }, [text]);

  return (
    <svg
      role="img"
      aria-label="Código QR"
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={total} height={total} fill="#ffffff" />
      <path d={d} fill="#06070A" />
    </svg>
  );
}
