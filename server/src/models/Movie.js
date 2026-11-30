import mongoose from 'mongoose'
const movieSchema = new mongoose.Schema({
  title:{type:String,required:true,trim:true,maxlength:160},
  description:{type:String,default:'',maxlength:3000},
  genre:{type:String,required:true,enum:['Action','Adventure','Comedy','Crime','Drama','Fantasy','Horror','Romance','Sci-Fi','Thriller']},
  year:{type:Number,required:true,min:1888,max:2100},
  poster:{type:String,default:''},
  videoPath:{type:String,required:true},
  videoMime:{type:String,required:true},
  createdAt:{type:Date,default:Date.now}
})
export default mongoose.model('Movie',movieSchema)