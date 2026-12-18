#!/usr/bin/env node
// Sample CPU and memory usage (both in %) of the machine we are running on, and append them
// as JSON lines (`{ "ts": <epoch ms>, "cpu": <%>, "mem": <%> }`) to a file until killed.
// Rendered on top of the build Gantt chart by nx-profile-to-svg.js.
//
// Percentages are relative to what we may actually use. In a container (CodeBuild, including
// CodeBuild-hosted GitHub Actions runners) /proc/stat, /proc/meminfo and os.cpus() describe the
// host, so we look up our own cgroup and use the nearest one (walking up) that has a CPU or
// memory limit. Without any limits (GitHub-hosted runner VMs) we use machine-wide numbers.
//
// Usage: node scripts/sample-resources.js <output.jsonl> [intervalSec=5]
const fs = require('fs');
const os = require('os');
const path = require('path');

const [output, intervalSec = '5'] = process.argv.slice(2);
if (!output) {
  console.error('Usage: sample-resources.js <output.jsonl> [intervalSec]');
  process.exit(1);
}

const CG = '/sys/fs/cgroup';
const IS_V2 = fs.existsSync(`${CG}/cgroup.controllers`);
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf-8').trim() : undefined);
const statField = (file, key) => {
  const m = read(file)?.match(new RegExp(`^${key} (\\d+)$`, 'm'));
  return m ? Number(m[1]) : 0;
};
const pct = (used, total) => Math.round(Math.min(100, Math.max(0, (used / total) * 100)) * 10) / 10;

/**
 * Nearest cgroup directory (starting at our own, walking up) for which `limitOf(dir)` returns a limit
 *
 * @param v1Controller the cgroup v1 controller hierarchy to look in (unused for cgroup v2)
 */
function limitedCgroup(v1Controller, limitOf) {
  const mount = IS_V2 ? CG : `${CG}/${v1Controller}`;
  if (!fs.existsSync(mount)) return undefined;
  const own = read('/proc/self/cgroup')?.split('\n').map((l) => l.split(':'))
    .find(([, controllers]) => (IS_V2 ? controllers === '' : controllers.split(',').includes(v1Controller)))?.[2];
  let dir = path.join(mount, own ?? '/');
  // With a private cgroup namespace (Docker's default) our cgroup is mounted at the root instead
  if (!fs.existsSync(dir)) dir = mount;
  for (; ; dir = path.dirname(dir)) {
    const limit = limitOf(dir);
    if (limit !== undefined) return { dir, limit };
    if (dir === mount) return undefined;
  }
}

/** CPU usage samplers return cumulative busy and available CPU seconds */
function cgroupCpu() {
  const cg = limitedCgroup('cpu', (dir) => {
    if (IS_V2) {
      const [quota, period] = read(`${dir}/cpu.max`)?.split(' ') ?? ['max'];
      return quota === 'max' ? undefined : Number(quota) / Number(period);
    }
    const quota = Number(read(`${dir}/cpu.cfs_quota_us`));
    return quota > 0 ? quota / Number(read(`${dir}/cpu.cfs_period_us`)) : undefined;
  });
  if (!cg) return undefined;
  const cpus = Math.min(cg.limit, os.availableParallelism());
  return {
    description: `cgroup ${cg.dir} (${cpus} CPUs)`,
    sample: () => ({
      busy: IS_V2 ? statField(`${cg.dir}/cpu.stat`, 'usage_usec') / 1e6 : Number(read(`${cg.dir}/cpuacct.usage`)) / 1e9,
      total: (Date.now() / 1e3) * cpus,
    }),
  };
}

function machineCpu() {
  return {
    description: `machine-wide (${os.cpus().length} CPUs)`,
    sample: () => os.cpus().reduce((acc, { times: t }) => ({
      busy: acc.busy + (t.user + t.nice + t.sys + t.irq) / 1e3,
      total: acc.total + (t.user + t.nice + t.sys + t.irq + t.idle) / 1e3,
    }), { busy: 0, total: 0 }),
  };
}

/** Memory samplers return the % in use, excluding reclaimable page cache */
function cgroupMem() {
  // Unlimited cgroups report 'max' (v2) or a huge number (v1)
  const cg = limitedCgroup('memory', (dir) => {
    const limit = Number(read(`${dir}/${IS_V2 ? 'memory.max' : 'memory.limit_in_bytes'}`));
    return limit < os.totalmem() ? limit : undefined;
  });
  if (!cg) return undefined;
  return {
    description: `cgroup ${cg.dir} (${(cg.limit / 2 ** 30).toFixed(1)} GiB)`,
    sample: () => (IS_V2
      ? pct(Number(read(`${cg.dir}/memory.current`)) - statField(`${cg.dir}/memory.stat`, 'inactive_file'), cg.limit)
      : pct(Number(read(`${cg.dir}/memory.usage_in_bytes`)) - statField(`${cg.dir}/memory.stat`, 'total_inactive_file'), cg.limit)),
  };
}

function machineMem() {
  const total = os.totalmem();
  return {
    description: `machine-wide (${(total / 2 ** 30).toFixed(1)} GiB)`,
    sample: () => {
      const available = read('/proc/meminfo')?.match(/^MemAvailable:\s+(\d+) kB$/m);
      return pct(total - (available ? Number(available[1]) * 1024 : os.freemem()), total);
    },
  };
}

const cpu = cgroupCpu() ?? machineCpu();
const mem = cgroupMem() ?? machineMem();
console.error(`Sampling to ${output}: CPU ${cpu.description}, memory ${mem.description}`);
fs.writeFileSync(output, '');

let prev = cpu.sample();
setInterval(() => {
  const now = cpu.sample();
  const cpuPct = pct(now.busy - prev.busy, now.total - prev.total);
  fs.appendFileSync(output, JSON.stringify({ ts: Date.now(), cpu: cpuPct, mem: mem.sample() }) + '\n');
  prev = now;
}, Number(intervalSec) * 1000);
