package com.wordsteps.study;

import android.app.*;
import android.content.*;
import android.net.*;
import android.os.*;
import java.io.IOException;

public final class GenerationService extends Service {
    private static final String CHANNEL = "wordsteps.generation";
    private static final int LIVE = 82, RESULT = 83;
    private static volatile Run current;
    private Run attached;
    private ConnectivityManager network;
    private PowerManager.WakeLock cpu;
    private final ConnectivityManager.NetworkCallback callback = new ConnectivityManager.NetworkCallback() {
        @Override public void onCapabilitiesChanged(Network n, NetworkCapabilities caps) { refreshNetwork(); }
        @Override public void onLost(Network n) { refreshNetwork(); }
        @Override public void onBlockedStatusChanged(Network n, boolean blocked) { refreshNetwork(); }
    };

    // One user-initiated queue. Workers sleep on this gate instead of polling or retrying paid requests.
    static final class Run {
        final String title;
        final int total;
        final MainActivity owner;
        int done;
        boolean online, ready;
        volatile boolean stopped;
        Run(MainActivity activity, String label, int count) {
            owner = activity;
            title = label;
            total = Math.max(1,count);
        }
        synchronized void awaitNetwork() throws IOException, InterruptedException {
            long deadline = SystemClock.elapsedRealtime() + 15000;
            while (!stopped && !ready) {
                long left = deadline - SystemClock.elapsedRealtime();
                if (left <= 0) throw new IOException("后台服务启动超时，请回到词间继续。");
                wait(left);
            }
            while (!stopped && !online) wait();
            if (stopped) throw new IOException("已暂停，进度已保留。");
        }
        synchronized void progress(int value) {
            if (stopped) return;
            done = Math.min(total,Math.max(0,value));
            if (ready) publish();
        }
        synchronized void connection(boolean available) {
            if (stopped || ready && available == online) return;
            ready = true;
            online = available;
            publish();
            owner.networkStatus(online);
            notifyAll();
        }
        private void publish() {
            manager(owner).notify(LIVE, notification(owner,this,null));
        }
        synchronized void halt() {
            stopped = true;
            notifyAll();
        }
    }

    static synchronized Run begin(MainActivity owner, String title, int total) {
        if (current != null) throw new IllegalStateException("已有生成任务");
        Run run = new Run(owner,title,total);
        current = run;
        try {
            owner.startForegroundService(new Intent(owner,GenerationService.class));
            return run;
        } catch (RuntimeException e) { current = null; throw e; }
    }

    static synchronized void finish(Run run, String result) {
        if (run == null || current != run) return;
        run.halt();
        current = null;
        run.owner.stopService(new Intent(run.owner,GenerationService.class));
        NotificationManager nm = manager(run.owner);
        if (result != null && nm.areNotificationsEnabled() && nm.getNotificationChannel(CHANNEL) != null)
            nm.notify(RESULT,notification(run.owner,run,result));
    }

    private static NotificationManager manager(Context c) { return c.getSystemService(NotificationManager.class); }
    private static Notification notification(Context c, Run run, String result) {
        PendingIntent open = PendingIntent.getActivity(c,0,new Intent(c,MainActivity.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String text = result != null ? result : (!run.ready ? "正在准备…" :
            (run.online ? "正在处理 " : "已断网，联网后自动继续 · ") + run.done + " / " + run.total);
        Notification.Builder b = new Notification.Builder(c,CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download_done).setContentTitle("词间 · " + run.title)
            .setContentText(text).setContentIntent(open).setOnlyAlertOnce(true)
            .setOngoing(result == null).setAutoCancel(result != null);
        if (result == null) b.setProgress(run.total,run.done,false);
        return b.build();
    }

    @Override public void onCreate() {
        super.onCreate();
        manager(this).createNotificationChannel(new NotificationChannel(CHANNEL,"AI 任务进度与结果",NotificationManager.IMPORTANCE_LOW));
        network = getSystemService(ConnectivityManager.class);
        cpu = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"WordSteps:Generation");
        cpu.setReferenceCounted(false);
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId) {
        Run run = current;
        if (run == null) { stopSelf(); return START_NOT_STICKY; }
        manager(this).cancel(RESULT);
        startForeground(LIVE,notification(this,run,null));
        if (attached == null) network.registerDefaultNetworkCallback(callback);
        attached = run;
        refreshNetwork();
        return START_NOT_STICKY;
    }
    private synchronized void refreshNetwork() {
        if (attached == null || attached.stopped) return;
        NetworkCapabilities caps = network.getNetworkCapabilities(network.getActiveNetwork());
        boolean online = caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        if (online && !cpu.isHeld()) cpu.acquire(6 * 60 * 60 * 1000L);
        if (!online && cpu.isHeld()) cpu.release();
        attached.connection(online);
    }
    @Override public void onTimeout(int startId, int type) {
        finish(attached,"已达系统后台时限，打开词间继续");
        stopSelf();
    }
    @Override public synchronized void onDestroy() {
        if (attached != null) {
            network.unregisterNetworkCallback(callback);
            attached.halt();
            attached = null;
        }
        if (cpu.isHeld()) cpu.release();
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
