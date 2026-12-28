"""python -m unittest discover tools/performance"""
import unittest
from stats import busy, compare, conclusive, nearest_rank, summarise, summarise_loop


def rounds(*gpu, lost=()):
    return [{'gpu': list(times), 'lost': list(lost), 'cpu': [1, 2, 3], 'whole': [4, 5, 6], 'calls': 7, 'triangles': 8} for times in gpu]


class Statistics(unittest.TestCase):
    def test_nearest_rank_takes_a_value_that_was_measured(self):
        self.assertEqual([nearest_rank(range(1, 101), share) for share in (0.5, 0.95, 0.99, 1)], [50, 95, 99, 100])
        self.assertEqual([nearest_rank([3], 0.95), nearest_rank([1, 2], 0.5), nearest_rank([], 0.5)], [3, 1, None])

    def test_takes_the_median_of_round_medians_and_pools_the_tail(self):
        part = summarise(rounds([1, 1, 1], [2, 2, 2], [9, 9, 90]))
        self.assertEqual([part['gpu'], part['gpu95'], part['spread'], part['samples'], part['invalidRounds']], [2, 90, 8, 9, 0])
        self.assertTrue(conclusive(part, 3))
        self.assertFalse(conclusive(part, 4))

    def test_all_missing_stays_missing(self):
        part = summarise(rounds([None, None], [None, None], lost=['unsupported', 'unsupported']))
        self.assertEqual([part[key] for key in ('gpu', 'gpu95', 'gpu99', 'spread')], [None] * 4)
        self.assertEqual([part['samples'], part['asked'], part['invalidRounds'], part['lost'], part['cpu']], [0, 4, 2, {'unsupported': 4}, 2])
        self.assertFalse(conclusive(part, 2))

    def test_a_round_without_times_beside_valid_ones(self):
        part = summarise(rounds([4, 4], [None, None], [6, 6]))
        self.assertEqual([part['gpu'], part['gpu95'], part['invalidRounds']], [5, 6, 1])
        self.assertFalse(conclusive(part, 3))

    def test_disjoint_samples_are_left_out_and_counted(self):
        part = summarise(rounds([4, None, 4, 4], lost=['disjoint']))
        self.assertEqual([part['gpu'], part['samples'], part['asked'], part['lost'], part['invalidRounds']], [4, 3, 4, {'disjoint': 1}, 0])
        self.assertEqual(summarise(rounds([4, None, None, None]))['invalidRounds'], 1)

    def test_no_rounds(self):
        self.assertFalse(conclusive(summarise([]), 3))

    def test_loop(self):
        columns = ['interval', 'update', 'submit', 'cpu', 'scale', 'shadows', 'width', 'height', 'calls', 'triangles']
        frames = [[None, 1, 2, 3, 1, 1, 100, 50, 9, 9], [10, 1, 2, 3, 1, 0, 100, 50, 9, 9], [30, 1, 2, 3, 0.5, 1, 50, 25, 9, 9]]
        found = summarise_loop({'columns': columns, 'frames': frames, 'gpu': [], 'lost': {'disjoint': 2}, 'seconds': 1}, 25)
        self.assertEqual([found['frames'], found['hitches'], found['interval']['p95'], found['shadowRenders'], found['scale']['least']], [3, 1, 30, 2, 0.5])
        self.assertEqual([found['gpu']['p95'], found['gpuSamples'], found['buffers']], [None, 0, ['100x50', '50x25']])
        self.assertIsNone(summarise_loop({'columns': columns, 'frames': []}, 25))

    def test_a_busy_processor_is_told_from_the_best_of_the_run(self):
        calm, slow = {'before': 100, 'after': 140}, {'before': 110, 'after': 160}
        self.assertEqual(busy([calm, slow], 1.5), [(slow, 100)])
        self.assertEqual(busy([], 1.5), [])

    def test_a_change_must_exceed_the_spread(self):
        run = lambda gpu, spread: {'gpu': gpu, 'spread': spread}
        self.assertEqual([compare(run(10, 1), run(now, 0.5))['verdict'] for now in (9.5, 8, 12)], ['within the spread', 'faster', 'slower'])
        self.assertEqual(compare(run(None, None), run(1, 0))['verdict'], 'inconclusive')


if __name__ == '__main__':
    unittest.main()
