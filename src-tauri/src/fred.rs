// Series macro de FRED — port de parse_fred_csv de server/api.py (ChartDesk).
// El CSV público tiene dos columnas (fecha, valor); los huecos vienen como ".".

use crate::models::FredPoint;

pub fn parse_fred_csv(body: &str) -> Vec<FredPoint> {
    let mut out = Vec::new();
    for (index, line) in body.lines().enumerate() {
        if index == 0 {
            continue;
        }
        let Some((date, raw)) = line.rsplit_once(',') else {
            continue;
        };
        let date = date.trim().trim_matches('"');
        let raw = raw.trim().trim_matches('"');
        if date.is_empty() {
            continue;
        }
        if let Ok(value) = raw.parse::<f64>() {
            if value.is_finite() {
                out.push(FredPoint {
                    date: date.to_string(),
                    value,
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_csv_and_skips_gaps() {
        let csv = "DATE,DGS10\n2026-12-01,4.35\n2026-12-02,.\n2026-12-03,4.41\n";
        let points = parse_fred_csv(csv);
        assert_eq!(points.len(), 2);
        assert_eq!(points[0].date, "2026-12-01");
        assert_eq!(points[0].value, 4.35);
        assert_eq!(points[1].value, 4.41);
    }
}
