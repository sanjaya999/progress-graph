use crate::api::Snapshot;
use serde_json::json;

pub fn overview() -> Snapshot {
    let day = chrono::Local::now().date_naive();
    let points: Vec<_> = [
        100, 102, 103, 101, 102, 99, 100, 103, 104, 101, 98, 96, 97, 99, 101, 100, 103, 105, 108,
        107, 106, 108, 110, 111, 109, 112, 113, 110, 111, 112,
    ]
    .into_iter()
    .enumerate()
    .map(|(i, index)| {
        let date = day - chrono::Duration::days(29 - i as i64);
        json!({"index":index,"label":date.format("%b %-d").to_string()})
    })
    .collect();
    Snapshot {
        profile: json!({"user":{"email":"demo@example.invalid"}}),
        plans: json!({
            "goals":[
                {"id":"walk","title":"Morning walk","cadence":"daily"},
                {"id":"read","title":"Read 20 pages","cadence":"daily"},
                {"id":"swim","title":"Swim twice","cadence":"weekly"}
            ],
            "checkIns":[{"goalId":"walk","periodKey":day.to_string(),"status":"done"}]
        }),
        analytics: json!({"points":points,"summary":{"currentIndex":112,"streakDays":6}}),
        day,
    }
}

pub fn configure(_: &mut crate::Desktop,_:&str){}
