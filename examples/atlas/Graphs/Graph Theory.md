---
title: Graph Theory
aliases: [Graphs]
tags: [graphs, algorithms, traversal]
---

A graph models **relationships**. In a rail network, each station is a vertex and each direct route is an edge.

## Choosing a route

The best algorithm depends on what you want to minimize.

- **Fewest stops.** Use [[Breadth-First Search]] to visit every station one hop away before moving on.
- **Shortest travel time.** Give each edge a weight in minutes. See [[Shortest Paths]] for the weighted case.

> [!tip] Try it on paper
> Draw a triangle. A direct train takes 25 minutes; two connecting trains take 8 and 9 minutes. Which route wins?

## Common questions

| Question                 | Start with         |
| ------------------------ | ------------------ |
| Is everything reachable? | [[Connectivity]]   |
| Can I come back?         | [[Cycles]]         |
| Cheapest network?        | [[Spanning Trees]] |

An undirected graph with `n` vertices has at most `n(n - 1) / 2` edges if we rule out loops and parallel edges.

## Further reading

[[Depth-First Search]] · [[Topological Sort]] · [[Networks]] · [[Data Structures]]
