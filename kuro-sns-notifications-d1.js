import { sendKuroD1PushForNotification } from "./kuro-push-d1.js";
const MIRROR_BINDINGS=["KURO_BACKEND_DB","KURO_ADMIN_DB","KURO_STORE_DB"];
const SQL="INSERT OR IGNORE INTO notifications (id,recipient_id,actor_id,type,created_at,read_at,group_id,message_id,notification_details) VALUES (?,?,?,?,?,?,?,?,?)";
export async function mirrorKuroSnsNotification(env,row) {
 const values=[String(row.id),String(row.recipient_id),String(row.actor_id),String(row.type),String(row.created_at),row.read_at??null,row.group_id??null,row.message_id??null,typeof row.notification_details==="string"?row.notification_details:JSON.stringify(row.notification_details||{})];
 const databases=MIRROR_BINDINGS.map(name=>env?.[name]).filter(db=>db&&typeof db.prepare==="function");
 const results=await Promise.allSettled(databases.map(db=>db.prepare(SQL).bind(...values).run()));
 const failed=results.filter(result=>result.status==="rejected").length;
 const inserted=results.some(result=>result.status==="fulfilled"&&Number(result.value?.meta?.changes||0)>0);
 if(failed)console.error("KURO SNS notification mirror replication incomplete",{id:values[0],total:databases.length,failed});
 const type=String(row.type||""),groupId=String(row.group_id||"");
 const autoPushType=["community","community_mention","community_message","community_reply","community_invite","group_invite","invite","system","announcement"].includes(type)||(type==="mention"&&!groupId);
 if(inserted&&autoPushType){
  try{await sendKuroD1PushForNotification(env,row)}
  catch(error){console.warn("KURO SNS mirrored notification push skipped",{type:row.type,message:String(error?.message||error).slice(0,160)})}
 }
 return {mirrored:results.length-failed,total:databases.length,complete:failed===0};
}

export async function deleteKuroSnsNotificationCopies(env,{messageId=null,groupId=null}={}) {
 const databases=MIRROR_BINDINGS.map(name=>env?.[name]).filter(db=>db&&typeof db.prepare==="function");
 if(!messageId&&!groupId)return {deleted:0};
 const sql=messageId&&groupId
  ?"DELETE FROM notifications WHERE message_id=? AND group_id=?"
  :messageId
   ?"DELETE FROM notifications WHERE message_id=? AND group_id IS NULL"
   :"DELETE FROM notifications WHERE group_id=?";
 const values=messageId&&groupId?[String(messageId),String(groupId)]:messageId?[String(messageId)]:[String(groupId)];
 const results=await Promise.allSettled(databases.map(db=>db.prepare(sql).bind(...values).run()));
 const failed=results.filter(result=>result.status==="rejected").length;
 if(failed)console.error("KURO SNS notification mirror deletion incomplete",{messageId,groupId,failed});
 return {deleted:results.length-failed,failed};
}
