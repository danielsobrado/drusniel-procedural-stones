"""Statistics of the Lab's measurements. A time that is missing stays missing; it never becomes a number."""
import math, statistics


def nearest_rank(values, share):
    """The smallest value that at least this share of all values does not exceed."""
    ordered = sorted(values)
    return ordered[max(0, math.ceil(share * len(ordered)) - 1)] if ordered else None


def median(values):
    return statistics.median(values) if values else None


def valid(values):
    return [value for value in values if value is not None]


def summarise(rounds, least=0.5):
    """One variant from its rounds of samples. A round counts when at least this share of its frames has a GPU time."""
    counted = [valid(one['gpu']) for one in rounds]
    good = [times for one, times in zip(rounds, counted) if times and len(times) >= least * len(one['gpu'])]
    medians = [median(times) for times in good]
    pooled = [time for times in good for time in times]
    lost = {}
    for one in rounds:
        for reason in one['lost']:
            lost[reason] = lost.get(reason, 0) + 1
    return {
        'gpu': median(medians), 'gpu95': nearest_rank(pooled, 0.95), 'gpu99': nearest_rank(pooled, 0.99),
        'spread': max(medians) - min(medians) if medians else None,
        'samples': len(pooled), 'asked': sum(len(one['gpu']) for one in rounds), 'lost': lost,
        'rounds': len(rounds), 'invalidRounds': len(rounds) - len(good),
        'cpu': median([median(one['cpu']) for one in rounds]), 'whole': median([median(one['whole']) for one in rounds]),
        'calls': rounds[-1]['calls'] if rounds else None, 'triangles': rounds[-1]['triangles'] if rounds else None}


def conclusive(part, rounds):
    """Whether every round that was asked for has its times."""
    return part['gpu'] is not None and part['rounds'] == rounds and part['invalidRounds'] == 0


def summarise_loop(watched, hitch):
    """Frames of the running loop; each has a value for every column."""
    column = {name: [frame[index] for frame in watched['frames']] for index, name in enumerate(watched['columns'])}
    if not watched['frames']:
        return None
    paces, scales, gpu = valid(column['interval']), column['scale'], watched['gpu']
    shares = lambda values: {'p50': nearest_rank(values, 0.5), 'p95': nearest_rank(values, 0.95), 'p99': nearest_rank(values, 0.99), 'most': max(values) if values else None}
    return {
        'frames': len(scales), 'seconds': watched['seconds'], 'interval': shares(paces), 'hitches': sum(pace > hitch for pace in paces),
        'update': shares(column['update']), 'submit': shares(column['submit']), 'cpu': shares(column['cpu']),
        'gpu': shares(gpu), 'gpuSamples': len(gpu), 'lost': watched['lost'],
        'scale': {'least': min(scales), 'median': median(scales), 'full': sum(scale > 0.999 for scale in scales) / len(scales)},
        'buffers': sorted({f'{width}x{height}' for width, height in zip(column['width'], column['height'])}),
        'shadowRenders': sum(column['shadows']), 'shadowFrames': sum(count > 0 for count in column['shadows']) / len(scales),
        'calls': median(column['calls']), 'triangles': median(column['triangles'])}


def compare(before, after):
    """The change of a GPU time beside what the rounds of either run differ by."""
    if before['gpu'] is None or after['gpu'] is None:
        return {'change': None, 'share': None, 'noise': None, 'verdict': 'inconclusive'}
    change, noise = after['gpu'] - before['gpu'], max(before['spread'], after['spread'])
    verdict = 'within the spread' if abs(change) <= noise else 'faster' if change < 0 else 'slower'
    return {'change': change, 'share': change / before['gpu'], 'noise': noise, 'verdict': verdict}


def busy(speeds, most):
    """Browsers whose fixed piece of work took over `most` times as long as at its best in the run, each with that best."""
    usual = min((one[at] for one in speeds for at in ('before', 'after')), default=0)
    return [(one, usual) for one in speeds if max(one['before'], one['after']) > most * usual]
