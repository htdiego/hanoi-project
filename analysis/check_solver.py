"""Verify the shared web/Python table using an independent BFS (stdlib only)."""
import json
from collections import deque
from pathlib import Path

table = json.loads((Path(__file__).resolve().parents[1] / 'src/solver-table.json').read_text(encoding='utf-8'))

def moves(state):
    for source in range(3):
        disk = next((i for i, peg in enumerate(state) if peg == source), None)
        if disk is None:
            continue
        for target in range(3):
            if target == source or any(state[i] == target for i in range(disk)):
                continue
            after = list(state)
            after[disk] = target
            yield {'disk': disk + 1, 'from': source, 'to': target}, tuple(after)

checked = 0
for n in (3, 4, 5, 6, 7):
    goal = (2,) * n
    distances = {goal: 0}
    queue = deque([goal])
    while queue:
        before = queue.popleft()
        for _, after in moves(before):
            if after not in distances:
                distances[after] = distances[before] + 1
                queue.append(after)
    assert len(distances) == 3 ** n
    assert distances[(0,) * n] == 2 ** n - 1
    for state, distance in distances.items():
        row = table['tables'][str(n)][','.join(map(str, state))]
        assert row['dist'] == distance
        expected = [move for move, after in moves(state) if distances[after] == distance - 1]
        assert row['optimal_moves'] == expected
        checked += 1
print(f'Python independently verified all {checked} shared states and optimal moves.')
