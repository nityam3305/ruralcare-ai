import express from "express";
import { cancelCareOrder, createCareOrder, listCareOrders, updateCareTask } from "../services/careOrderService.js";
const router=express.Router();
function respondError(res,error,next){ if(error.status) return res.status(error.status).json({success:false,error:error.message,code:error.code}); return next(error); }
router.get("/",async(req,res,next)=>{try{return res.json({success:true,orders:await listCareOrders(req.auth,{history:req.query.history==="true"})});}catch(e){return respondError(res,e,next);}});
router.post("/",async(req,res,next)=>{try{const result=await createCareOrder(req.body,req.auth);return res.status(result.replay?200:201).json({success:true,...result});}catch(e){return respondError(res,e,next);}});
router.patch("/:orderId/cancel",async(req,res,next)=>{try{return res.json({success:true,...await cancelCareOrder(req.params.orderId,req.auth)});}catch(e){return respondError(res,e,next);}});
router.post("/:orderId/status",async(req,res,next)=>{try{return res.json({success:true,...await updateCareTask(req.params.orderId,req.body,req.auth)});}catch(e){return respondError(res,e,next);}});
export default router;
