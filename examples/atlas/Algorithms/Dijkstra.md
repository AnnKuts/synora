---
title: Dijkstra
tags: [graphs, algorithms, traversal]
---

Find the **shortest path** from one station to every other station. All travel times must be nonnegative.

## How it works

1. Set the starting distance to zero.
2. Take the closest unsettled station from a [[Priority Queue]].
3. Update each neighbor if the new route is shorter.

## Relaxing an edge

```python
candidate = distance[u] + minutes
if candidate < distance[v]:
    distance[v] = candidate
    previous[v] = u
```

Compare [[Greedy Search]] and [[Shortest Paths]].
