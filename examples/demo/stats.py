import statistics

readings = [20.1, 19.8, 20.4, 20.0, 19.9, 20.3]
print(f"{len(readings)} readings")
print(f"mean  = {statistics.mean(readings):.3f}")
print(f"stdev = {statistics.stdev(readings):.3f}")
