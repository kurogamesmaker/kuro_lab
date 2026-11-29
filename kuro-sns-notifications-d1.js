const MIRROR_BINDINGS=["KURO_BACKEND_DB","KURO_ADMIN_DB","KURO_STORE_DB"];
const SQL="INSERT OR IGNORE INTO notifications (id,recipient_id,actor_id,type,created_at,read_at,group_id,message_id,notification_details) VALUES (?,?,?,?,?,?,?,?,?)";
export async function mirrorKuroSnsNotification(env,row) {
 const values=[String(row.id),String(row.recipient_id),String(row.actor_id),String(row.type),String(row.created_at),row.read_at??null,row.group_id??null,row.message_id??null,typeof row.notification_details==="string"?row.notification_details:JSON.stringify(row.notification_details||{})];
 const databases=MIRROR_BINDINGS.map(name=>env?.[name]).filter(db=>db&&typeof db.prepare==="function");
 const results=await Promise.allSettled(databases.map(db=>db.prepare(SQL).bind(...values).run()));
 const failed=results.filter(result=>result.status==="rejected").length;
 if(failed)console.error("KURO SNS notification mirror replication incomplete",{id:values[0],total:databases.length,failed});
 return {mirrored:results.length-failed,total:databases.length,complete:failed===0};
}
