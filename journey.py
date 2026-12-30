from collections import deque
from datetime import date

# A connected, simplified three-line demo network. Adjacency represents the
# next represented station, rather than every real-world intermediate stop.
STATIONS = {
    "Purple": ["Whitefield", "Baiyappanahalli", "MG Road", "Cubbon Park", "Majestic", "Vijayanagar"],
    "Green": ["Nagasandra", "Mahalakshmi", "Rajajinagar", "Majestic", "Lalbagh", "Jayanagar", "RV Road", "Silk Institute"],
    "Yellow": ["RV Road", "Jayadeva Hospital", "BTM Layout", "Bommasandra"],
}


def graph():
    neighbors = {station: {} for stations in STATIONS.values() for station in stations}
    for line, stations in STATIONS.items():
        for left, right in zip(stations, stations[1:]):
            neighbors[left][right] = line
            neighbors[right][left] = line
    return neighbors


def journey_plan(journey):
    if not journey:
        return None
    start, end = journey.get("origin"), journey.get("destination")
    neighbors = graph()
    if start not in neighbors or end not in neighbors or start == end:
        raise ValueError("Choose two different stations for your journey.")
    lost = date.fromisoformat(journey.get("lost_date", ""))
    if lost > date.today():
        raise ValueError("Journey date cannot be in the future.")
    queue = deque([start])
    parent = {start: None}
    while queue:
        current = queue.popleft()
        if current == end:
            break
        for next_station in neighbors[current]:
            if next_station not in parent:
                parent[next_station] = current
                queue.append(next_station)
    if end not in parent:
        raise ValueError("No connected route is available.")
    stations = []
    current = end
    while current is not None:
        stations.append(current)
        current = parent[current]
    stations.reverse()
    legs = [neighbors[a][b] for a,b in zip(stations, stations[1:])]
    path = [{"station": station, "line": legs[min(i,len(legs)-1)],
             "transfer": 0<i<len(legs) and legs[i-1]!=legs[i]}
            for i,station in enumerate(stations)]
    nearby = sorted({other for station in stations for other in neighbors[station] if other not in stations})
    return {"origin":start, "destination":end, "lost_date":lost.isoformat(), "path":path, "nearby":nearby}


def journey_match(item, plan, similarity, has_query):
    days = (date.fromisoformat(item["found"]) - date.fromisoformat(plan["lost_date"])).days
    if days < 0:
        return None
    on_route = item["station"] in {step["station"] for step in plan["path"]}
    nearby = item["station"] in plan["nearby"]
    location = 1 if on_route else .55 if nearby else 0
    if not location and (not has_query or similarity < .65):
        return None
    if has_query and similarity <= 0:
        return None
    timing = 1 if days == 0 else .7 if days == 1 else .4 if days <= 3 else .15
    score = .65 * max(0, min(similarity, 1)) + .25 * location + .1 * timing if has_query else .8 * location + .2 * timing
    return {"score":round(score,3),
            "similarity":round(similarity,3) if has_query else None,
            "location":"On your route" if on_route else "Near your route" if nearby else "Outside your route",
            "timing":"Found on travel date" if days == 0 else f"Found {days} day{'s' if days != 1 else ''} after travel"}
