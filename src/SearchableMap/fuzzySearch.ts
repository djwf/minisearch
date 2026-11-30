/* eslint-disable no-labels */
import { LEAF } from './TreeIterator'
import type { RadixTree } from './types'

export type FuzzyResult<T> = [T, number]

export type FuzzyResults<T> = Map<string, FuzzyResult<T>>

type MatrixRow = Uint8Array | Uint32Array

/**
 * @ignore
 */
export const fuzzySearch = <T = any>(node: RadixTree<T>, query: string, maxDistance: number): FuzzyResults<T> => {
  const results: FuzzyResults<T> = new Map()
  if (query === undefined) return results

  // Number of columns in the Levenshtein matrix.
  const n = query.length + 1

  // Matching terms can never be longer than N + maxDistance.
  const m = n + maxDistance

  // No cell is ever greater than m + 1, so single bytes are enough for short
  // queries, while longer ones need wider integers to avoid wrapping around.
  const Row = m < 255 ? Uint8Array : Uint32Array

  // Rows are allocated only when a term in the tree is long enough to reach them.
  // Allocating all m rows upfront would take memory quadratic in the query
  // length, even if all terms are short.
  const createRow = (i: number): MatrixRow => {
    const row = new Row(n).fill(maxDistance + 1)
    row[0] = i
    return row
  }

  // Fill first matrix row with numbers: 0 1 2 3 ... (each following row starts
  // with its own index)
  const matrix = [createRow(0)]
  for (let j = 0; j < n; ++j) matrix[0][j] = j

  recurse(
    node,
    query,
    maxDistance,
    results,
    matrix,
    createRow,
    1,
    m,
    n,
    ''
  )

  return results
}

// Modified version of http://stevehanov.ca/blog/?id=114

// This builds a Levenshtein matrix for a given query and continuously updates
// it for nodes in the radix tree that fall within the given maximum edit
// distance. Keeping the same matrix around is beneficial especially for larger
// edit distances.
//
//           k   a   t   e   <-- query
//       0   1   2   3   4
//   c   1   1   2   3   4
//   a   2   2   1   2   3
//   t   3   3   2   1  [2]  <-- edit distance
//   ^
//   ^ term in radix tree, rows are added and removed as needed

const recurse = <T = any>(
  node: RadixTree<T>,
  query: string,
  maxDistance: number,
  results: FuzzyResults<T>,
  matrix: MatrixRow[],
  createRow: (i: number) => MatrixRow,
  depth: number,
  m: number,
  n: number,
  prefix: string
): void => {
  key: for (const key of node.keys()) {
    if (key === LEAF) {
      // We've reached a leaf node. Check if the edit distance acceptable and
      // store the result if it is.
      const distance = matrix[depth - 1][n - 1]
      if (distance <= maxDistance) {
        results.set(prefix, [node.get(key)!, distance])
      }
    } else {
      // Iterate over all characters in the key. Update the Levenshtein matrix
      // and check if the minimum distance in the last row is still within the
      // maximum edit distance. If it is, we can recurse over all child nodes.
      let i = depth
      for (let pos = 0; pos < key.length; ++pos, ++i) {
        // Terms this long cannot be within the maximum edit distance.
        if (i >= m) continue key

        const char = key[pos]
        const prevRow = matrix[i - 1]
        const thisRow = matrix[i] || (matrix[i] = createRow(i))

        // Initialize the minimum distance in the current row with the value of
        // its first column.
        let minDistance = thisRow[0]

        const jmin = Math.max(0, i - maxDistance - 1)
        const jmax = Math.min(n - 1, i + maxDistance)

        // Iterate over remaining columns (characters in the query).
        for (let j = jmin; j < jmax; ++j) {
          const different = char !== query[j]

          // It might make sense to only read the matrix positions used for
          // deletion/insertion if the characters are different. But we want to
          // avoid conditional reads for performance reasons.
          const rpl = prevRow[j] + +different
          const del = prevRow[j + 1] + 1
          const ins = thisRow[j] + 1

          const dist = thisRow[j + 1] = Math.min(rpl, del, ins)

          if (dist < minDistance) minDistance = dist
        }

        // Because distance will never decrease, we can stop. There will be no
        // matching child nodes.
        if (minDistance > maxDistance) {
          continue key
        }
      }

      recurse(
        node.get(key)!,
        query,
        maxDistance,
        results,
        matrix,
        createRow,
        i,
        m,
        n,
        prefix + key
      )
    }
  }
}

export default fuzzySearch
