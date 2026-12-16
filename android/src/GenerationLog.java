package com.wordsteps.study;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.*;

// Only the active job and its exact request/response pairs. Never store credentials.
final class GenerationLog extends SQLiteOpenHelper {
    GenerationLog(Context c) { super(c.getApplicationContext(),"generation.db",null,1); }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE work (request TEXT PRIMARY KEY, result TEXT NOT NULL)");
    }
    @Override public void onUpgrade(SQLiteDatabase db,int from,int to) { throw new IllegalStateException(); }
    synchronized String read(String key) {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT result FROM work WHERE request=?",new String[]{key})) {
            return c.moveToFirst() ? c.getString(0) : null;
        }
    }
    synchronized void write(String key,String value) {
        getWritableDatabase().execSQL("INSERT OR REPLACE INTO work VALUES (?,?)",new Object[]{key,value});
    }
    synchronized void begin(String spec) {
        String old = read("job");
        if (old != null && !old.equals(spec)) throw new IllegalStateException("请先处理上次任务");
        write("job",spec);
    }
    synchronized boolean uncertain() {
        try (Cursor c = getReadableDatabase().rawQuery("SELECT 1 FROM work WHERE result='' LIMIT 1",null)) {
            return c.moveToFirst();
        }
    }
    // Only the current job is retained. Recheck saved English text before regrouping missing words.
    synchronized String passage(int index) {
        try (Cursor c = getReadableDatabase().rawQuery(
                "SELECT result FROM work WHERE request GLOB '/api/passage:*' AND result<>'' ORDER BY rowid LIMIT 1 OFFSET ?",
                new String[]{String.valueOf(index)})) {
            return c.moveToFirst() ? c.getString(0) : null;
        }
    }
    synchronized void remove(String key) {
        getWritableDatabase().delete("work","request=?",new String[]{key});
    }
    synchronized void clear() { getWritableDatabase().delete("work",null,null); }
}
