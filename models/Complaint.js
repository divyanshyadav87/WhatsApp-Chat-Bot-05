const mongoose = require("mongoose");

const ComplaintSchema = new mongoose.Schema({
  complaintId: String,
  description: String,
  location: {
    lat: String,
    lng: String,
    address: String,
  },
  imageUrl: String,
  status: {
    type: String,
    default: "Pending",
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model("Complaint", ComplaintSchema);